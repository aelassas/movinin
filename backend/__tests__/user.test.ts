import 'dotenv/config'
import { jest } from '@jest/globals'
import request from 'supertest'
import url from 'url'
import path from 'path'
import asyncFs from 'node:fs/promises'
import { nanoid } from 'nanoid'
import bcrypt from 'bcrypt'
import * as movininTypes from ':movinin-types'
import app from '../src/app'
import * as databaseHelper from '../src/utils/databaseHelper'
import * as testHelper from './testHelper'
import * as authHelper from '../src/utils/authHelper'
import * as env from '../src/config/env.config'
import User from '../src/models/User'
import Token from '../src/models/Token'
import PushToken from '../src/models/PushToken'
import Property from '../src/models/Property'
import Booking from '../src/models/Booking'
import * as helper from '../src/utils/helper'

const __filename = url.fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const AVATAR1 = 'avatar1.jpg'
const AVATAR1_PATH = path.resolve(__dirname, `./img/${AVATAR1}`)
const AVATAR2 = 'avatar2.png'
const AVATAR2_PATH = path.resolve(__dirname, `./img/${AVATAR2}`)

let USER1_ID: string
let USER2_ID: string
let ADMIN_ID: string

const USER1_EMAIL = `${testHelper.getName('user1')}@test.movinin.io`
const USER1_PASSWORD = testHelper.PASSWORD
const USER2_EMAIL = `${testHelper.getName('user2')}@test.movinin.io`
const ADMIN_EMAIL = `${testHelper.getName('admin')}@test.movinin.io`

//
// Connecting and initializing the database before running the test suite
//
beforeAll(async () => {
  testHelper.initializeLogger()

  await databaseHelper.connect(env.DB_URI, false, false)

  await testHelper.initialize()
})

//
// Closing and cleaning the database connection after running the test suite
//
afterAll(async () => {
  await testHelper.close()

  await Token.deleteMany({ user: { $in: [ADMIN_ID] } })

  await databaseHelper.close()
})

afterEach(() => {
  jest.clearAllMocks()
  jest.resetModules()
})

//
// Unit tests
//

describe('POST /api/sign-up', () => {
  it('should create a user', async () => {
    const tempAvatar = path.join(env.CDN_TEMP_USERS, AVATAR1)
    if (!(await helper.pathExists(tempAvatar))) {
      await asyncFs.copyFile(AVATAR1_PATH, tempAvatar)
    }
    const payload: movininTypes.SignUpPayload = {
      email: USER1_EMAIL,
      password: USER1_PASSWORD,
      fullName: 'user1',
      language: testHelper.LANGUAGE,
      birthDate: new Date(1992, 5, 25),
      phone: '09090909',
      avatar: AVATAR1,
    }
    let res = await request(app)
      .post('/api/sign-up')
      .send(payload)
    expect(res.statusCode).toBe(200)
    let user = await User.findOne({ email: USER1_EMAIL })
    expect(user).not.toBeNull()
    USER1_ID = user?._id.toString() || ''
    expect(user?.type).toBe(movininTypes.UserType.User)
    expect(user?.email).toBe(payload.email)
    expect(user?.fullName).toBe(payload.fullName)
    expect(user?.language).toBe(payload.language)
    expect(user?.birthDate).toStrictEqual(payload.birthDate)
    expect(user?.phone).toBe(payload.phone)
    let token = await Token.findOne({ user: USER1_ID })
    expect(token).not.toBeNull()
    expect(token?.token.length).toBeGreaterThan(0)

    const email = testHelper.GetRandomEmail()
    payload.email = email
    payload.avatar = `${nanoid()}.jpg`
    res = await request(app)
      .post('/api/sign-up')
      .send(payload)
    expect(res.statusCode).toBe(200)
    user = await User.findOne({ email })
    expect(user).not.toBeNull()
    await user?.deleteOne()
    token = await Token.findOne({ user: user?._id })
    expect(token).not.toBeNull()
    expect(token?.token.length).toBeGreaterThan(0)
    await token?.deleteOne()

    res = await request(app)
      .post('/api/sign-up')
    expect(res.statusCode).toBe(400)

    // test failure (smtp failed)
    payload.email = testHelper.GetRandomEmail()
    // Mock mailHelper to simulate an error
    jest.unstable_mockModule('../src/utils/mailHelper.js', () => ({
      sendMail: jest.fn(() => Promise.reject(new Error('SMTP failed')))
    }))

    jest.resetModules()
    await jest.isolateModulesAsync(async () => {
      const env = await import('../src/config/env.config.js')
      const newApp = (await import('../src/app.js')).default
      const dbh = await import('../src/utils/databaseHelper.js')

      await dbh.close()
      await dbh.connect(env.DB_URI, false, false)

      res = await request(newApp)
        .post('/api/sign-up')
        .send(payload)
      expect(res.statusCode).toBe(400)
      user = await User.findOne({ email: payload.email })
      expect(user).toBeFalsy()
      await dbh.close()
    })

    jest.unstable_mockModule('../src/utils/mailHelper.js', () => ({
      sendMail: jest.fn(() => Promise.reject(new Error('SMTP failed'))),
    }))

    jest.resetModules()

    await jest.isolateModulesAsync(async () => {
      const env = await import('../src/config/env.config.js')
      const User = (await import('../src/models/User.js')).default
      const newApp = (await import('../src/app.js')).default
      const dbh = await import('../src/utils/databaseHelper.js')

      await dbh.close()
      await dbh.connect(env.DB_URI, false, false)

      // Create a mock user model with failing deleteOne
      const email = testHelper.GetRandomEmail()

      // Mock deleteOne to fail
      const deleteOneMock = jest
        .spyOn(User.prototype, 'deleteOne')
        .mockImplementation(() => Promise.reject(new Error('deleteOne failed')))

      const payload = {
        fullName: 'user',
        email,
        language: testHelper.LANGUAGE,
        password: USER1_PASSWORD,
        birthDate: new Date(1992, 5, 25),
        phone: '09090909',
      }

      res = await request(newApp)
        .post('/api/sign-up')
        .send(payload)
      expect(res.statusCode).toBe(400)
      expect(deleteOneMock).toHaveBeenCalled()
      deleteOneMock.mockRestore()
      await User.deleteOne({ email })
      const deletedUser = await User.findOne({ email })
      expect(deletedUser).toBeNull()
      await dbh.close()
    })
  })
})

// eslint-disable-next-line jest/no-disabled-tests
describe.skip('POST /api/admin-sign-up', () => {
  it('should create an admin user', async () => {
    const payload: movininTypes.SignUpPayload = {
      email: ADMIN_EMAIL,
      password: testHelper.PASSWORD,
      fullName: 'admin',
      language: testHelper.LANGUAGE,
      birthDate: new Date(1992, 5, 25),
      phone: '09090909',
    }

    const res = await request(app)
      .post('/api/admin-sign-up')
      .send(payload)

    expect(res.statusCode).toBe(200)

    const user = await User.findOne({ email: ADMIN_EMAIL })
    expect(user).not.toBeNull()
    ADMIN_ID = user?._id.toString() || ''
    expect(user?.type).toBe(movininTypes.UserType.Admin)
    expect(user?.email).toBe(payload.email)
    expect(user?.fullName).toBe(payload.fullName)
    expect(user?.language).toBe(payload.language)
    expect(user?.birthDate).toStrictEqual(payload.birthDate)
    expect(user?.phone).toBe(payload.phone)
    const token = await Token.findOne({ user: ADMIN_ID })
    expect(token).not.toBeNull()
    expect(token?.token.length).toBeGreaterThan(0)
  })
})

describe('POST /api/create-user', () => {
  it('should create a user', async () => {
    const token = await testHelper.signinAsAdmin()

    const tempAvatar = path.join(env.CDN_TEMP_USERS, AVATAR1)
    if (!(await helper.pathExists(tempAvatar))) {
      await asyncFs.copyFile(AVATAR1_PATH, tempAvatar)
    }

    let payload: movininTypes.CreateUserPayload = {
      email: USER2_EMAIL,
      fullName: 'user2',
      language: testHelper.LANGUAGE,
      birthDate: new Date(1992, 5, 25),
      phone: '09090909',
      location: 'location',
      bio: 'bio',
      avatar: AVATAR1,
    }

    let res = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    let user = await User.findOne({ email: USER2_EMAIL })
    expect(user).not.toBeNull()
    USER2_ID = user?._id.toString() || ''
    expect(user?.type).toBe(movininTypes.UserType.User)
    expect(user?.email).toBe(payload.email)
    expect(user?.fullName).toBe(payload.fullName)
    expect(user?.language).toBe(payload.language)
    expect(user?.birthDate).toStrictEqual(payload.birthDate)
    expect(user?.phone).toBe(payload.phone)
    expect(user?.location).toBe(payload.location)
    expect(user?.bio).toBe(payload.bio)
    let userToken = await Token.findOne({ user: USER2_ID })
    expect(userToken).not.toBeNull()
    expect(userToken?.token.length).toBeGreaterThan(0)
    await userToken?.deleteOne()

    payload = {
      email: testHelper.GetRandomEmail(),
      fullName: 'admin',
      language: testHelper.LANGUAGE,
      birthDate: new Date(1992, 5, 25),
      phone: '09090909',
      location: 'location',
      bio: 'bio',
      avatar: AVATAR1,
      type: movininTypes.UserType.Admin,
    }
    res = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    user = await User.findOne({ email: payload.email })
    expect(user).not.toBeNull()
    expect(user?.type).toBe(payload.type)
    expect(user?.email).toBe(payload.email)
    expect(user?.fullName).toBe(payload.fullName)
    expect(user?.language).toBe(payload.language)
    expect(user?.birthDate).toStrictEqual(payload.birthDate)
    expect(user?.phone).toBe(payload.phone)
    expect(user?.location).toBe(payload.location)
    expect(user?.bio).toBe(payload.bio)
    await user?.deleteOne()
    userToken = await Token.findOne({ user: user?._id })
    expect(userToken).not.toBeNull()
    expect(userToken?.token.length).toBeGreaterThan(0)
    await userToken?.deleteOne()

    let email = testHelper.GetRandomEmail()
    payload.email = email
    payload.avatar = undefined
    res = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    user = await User.findOne({ email })
    expect(user).not.toBeNull()
    await user?.deleteOne()
    userToken = await Token.findOne({ user: user?._id })
    expect(userToken).not.toBeNull()
    expect(userToken?.token.length).toBeGreaterThan(0)
    await userToken?.deleteOne()

    payload.email = USER2_EMAIL
    payload.avatar = 'unknown.jpg'
    res = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    email = testHelper.GetRandomEmail()
    payload.email = email
    payload.password = 'password'
    res = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    const deleteRes = await User.deleteOne({ email })
    expect(deleteRes.deletedCount).toBe(1)

    await testHelper.signout(token)
  })
})

describe('POST /api/create-user authorization', () => {
  const agencyPassword = 'Synthetic-User-Creation-Password!'
  const agencyEmail = testHelper.GetRandomEmail()
  const adminAllowedCandidateEmails = [
    testHelper.GetRandomEmail(),
    testHelper.GetRandomEmail(),
    testHelper.GetRandomEmail(),
  ]
  const adminCandidateEmail = testHelper.GetRandomEmail()
  const agencyCandidateEmail = testHelper.GetRandomEmail()
  const foreignCandidateEmail = testHelper.GetRandomEmail()
  const driverCandidateEmail = testHelper.GetRandomEmail()
  const invalidRoleCandidateEmail = testHelper.GetRandomEmail()
  let agencyId: string

  beforeAll(async () => {
    agencyId = await testHelper.createAgency(agencyEmail, 'User Creation Test Agency')
  })

  afterAll(async () => {
    await User.deleteMany({
      email: {
        $in: [
          ...adminAllowedCandidateEmails,
          adminCandidateEmail,
          agencyCandidateEmail,
          foreignCandidateEmail,
          driverCandidateEmail,
          invalidRoleCandidateEmail,
        ],
      },
    })
    if (agencyId) {
      await testHelper.deleteAgency(agencyId)
    }
  })

  const createPayload = (email: string, type?: string, agency?: string): movininTypes.CreateUserPayload => ({
    email,
    fullName: 'Synthetic User Creation Candidate',
    language: testHelper.LANGUAGE,
    phone: '',
    location: '',
    bio: '',
    password: agencyPassword,
    type,
    agency,
  })

  it('restricts agency-created roles and binds permitted users to the authenticated agency', async () => {
    const agencyToken = await testHelper.generateToken(agencyId)

    let response = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, agencyToken)
      .send(createPayload(adminCandidateEmail, movininTypes.UserType.Admin))
    expect(response.statusCode).toBe(403)
    expect(await User.findOne({ email: adminCandidateEmail })).toBeNull()

    response = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, agencyToken)
      .send(createPayload(agencyCandidateEmail, movininTypes.UserType.Agency))
    expect(response.statusCode).toBe(403)
    expect(await User.findOne({ email: agencyCandidateEmail })).toBeNull()

    response = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, agencyToken)
      .send(createPayload(foreignCandidateEmail, movininTypes.UserType.User, testHelper.GetRandromObjectIdAsString()))
    expect(response.statusCode).toBe(403)
    expect(await User.findOne({ email: foreignCandidateEmail })).toBeNull()

    response = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, agencyToken)
      .send(createPayload(driverCandidateEmail, movininTypes.UserType.User))
    expect(response.statusCode).toBe(200)
    const driver = await User.findOne({ email: driverCandidateEmail })
    expect(driver).not.toBeNull()
    expect(driver?.type).toBe(movininTypes.UserType.User)
    expect(driver?.agency?.toString()).toBe(agencyId)
    expect(driver?.password).not.toBe(agencyPassword)
    expect(await bcrypt.compare(agencyPassword, driver!.password!)).toBe(true)

    response = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, agencyToken)
      .send(createPayload(invalidRoleCandidateEmail, 'super-admin'))
    expect(response.statusCode).toBe(400)
    expect(await User.findOne({ email: invalidRoleCandidateEmail })).toBeNull()
  })

  it('rejects ordinary, unauthenticated, and invalid-token callers', async () => {
    const payload = createPayload(testHelper.GetRandomEmail(), movininTypes.UserType.User)
    const userToken = await testHelper.generateToken(testHelper.getUserId())

    const ordinaryUserResponse = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, userToken)
      .send(payload)
    expect(ordinaryUserResponse.statusCode).toBe(403)

    const unauthenticatedResponse = await request(app)
      .post('/api/create-user')
      .send(payload)
    expect(unauthenticatedResponse.statusCode).toBe(403)

    const invalidTokenResponse = await request(app)
      .post('/api/create-user')
      .set(env.X_ACCESS_TOKEN, 'invalid-synthetic-token')
      .send(payload)
    expect(invalidTokenResponse.statusCode).toBe(401)
  })

  it('allows an authenticated Admin to create an allowed account type', async () => {
    const adminToken = await testHelper.signinAsAdmin()
    const allowedTypes = [movininTypes.UserType.User, movininTypes.UserType.Agency, movininTypes.UserType.Admin]

    for (const [index, type] of allowedTypes.entries()) {
      const email = adminAllowedCandidateEmails[index]
      const response = await request(app)
        .post('/api/create-user')
        .set(env.X_ACCESS_TOKEN, adminToken)
        .send(createPayload(email, type))

      expect(response.statusCode).toBe(200)
      const createdUser = await User.findOne({ email })
      expect(createdUser).not.toBeNull()
      expect(createdUser?.type).toBe(type)
      expect(createdUser?.password).not.toBe(agencyPassword)
      expect(await bcrypt.compare(agencyPassword, createdUser!.password!)).toBe(true)
    }

    await testHelper.signout(adminToken)
  })
})

describe('GET /api/check-token/:type/:userId/:email/:token', () => {
  it("should check user's token", async () => {
    const user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    user!.active = false
    await user!.save()

    const userToken = await Token.findOne({ user: USER1_ID })
    expect(userToken).not.toBeNull()
    const token = userToken?.token
    expect(token?.length).toBeGreaterThan(1)

    let res = await request(app)
      .get(`/api/check-token/${movininTypes.AppType.Frontend}/${USER1_ID}/${USER1_EMAIL}/${token}`)
    expect(res.statusCode).toBe(200)

    res = await request(app)
      .get(`/api/check-token/${movininTypes.AppType.Admin}/${USER1_ID}/${USER1_EMAIL}/${token}`)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .get(`/api/check-token/${movininTypes.AppType.Frontend}/${USER2_ID}/${USER1_EMAIL}/${token}`)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .get(`/api/check-token/${movininTypes.AppType.Frontend}/${testHelper.GetRandromObjectIdAsString()}/${USER1_EMAIL}/${token}`)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .get(`/api/check-token/${movininTypes.AppType.Frontend}/${USER1_ID}/${USER1_EMAIL}/${nanoid()}`)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .get(`/api/check-token/${movininTypes.AppType.Frontend}/0/${USER1_EMAIL}/${token}`)
    expect(res.statusCode).toBe(400)
  })
})

describe('POST /api/activate', () => {
  it("should activate user's account", async () => {
    const userToken = await Token.findOne({ user: USER1_ID })
    expect(userToken).not.toBeNull()
    const token = userToken?.token
    expect(token?.length).toBeGreaterThan(1)
    const payload: movininTypes.ActivatePayload = {
      userId: USER1_ID,
      password: testHelper.PASSWORD,
      token: token!,
    }
    let res = await request(app)
      .post('/api/activate')
      .send(payload)
    expect(res.statusCode).toBe(200)
    const user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.active).toBeTruthy()
    expect(user?.verified).toBeTruthy()
    expect(await Token.findOne({ user: USER1_ID })).toBeNull()

    payload.userId = USER2_ID
    res = await request(app)
      .post('/api/activate')
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload.userId = testHelper.GetRandromObjectIdAsString()
    res = await request(app)
      .post('/api/activate')
      .send(payload)
    expect(res.statusCode).toBe(204)


    payload.userId = '0'
    res = await request(app)
      .post('/api/activate')
      .send(payload)
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .post('/api/activate')
    expect(res.statusCode).toBe(400)
  })
})

describe('GET /api/confirm-email/:email/:token', () => {
  it('should send confirmation email', async () => {
    let user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    user!.verified = false
    await user?.save()
    const userToken = new Token({ user: USER1_ID, token: helper.generateToken() })
    await userToken.save()
    const token = userToken.token
    expect(token.length).toBeGreaterThan(1)
    let res = await request(app)
      .get(`/api/confirm-email/${USER1_EMAIL}/${token}`)
    expect(res.statusCode).toBe(200)

    user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.verified).toBeTruthy()
    res = await request(app)
      .get(`/api/confirm-email/${USER1_EMAIL}/${token}`)
    expect(res.statusCode).toBe(200)

    res = await request(app)
      .get(`/api/confirm-email/${testHelper.GetRandomEmail()}/${token}`)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .get(`/api/confirm-email/${USER1_EMAIL}/${nanoid()}`)
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .get(`/api/confirm-email/unknown/${nanoid()}`)
    expect(res.statusCode).toBe(400)
  })
})

describe('POST /api/resend/:type/:email/:reset', () => {
  it('should resend validation email', async () => {
    let user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    user!.active = true
    await user!.save()
    let reset = true
    let res = await request(app)
      .post(`/api/resend/${movininTypes.AppType.Frontend}/${USER1_EMAIL}/${reset}`)
    expect(res.statusCode).toBe(200)

    reset = false
    // res = await request(app)
    //   .post(`/api/resend/${movininTypes.AppType.Admin}/${ADMIN_EMAIL}/${reset}`)
    // expect(res.statusCode).toBe(200)
    // user = await User.findById(ADMIN_ID)
    // expect(user).not.toBeNull()
    // expect(user?.active).toBeFalsy()

    user = await User.findById(USER1_ID)
    expect(user?.active).toBeTruthy()

    res = await request(app)
      .post(`/api/resend/${movininTypes.AppType.Admin}/${USER1_EMAIL}/${reset}`)
    expect(res.statusCode).toBe(403)

    res = await request(app)
      .post(`/api/resend/${movininTypes.AppType.Frontend}/${testHelper.GetRandomEmail()}/${reset}`)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .post(`/api/resend/${movininTypes.AppType.Frontend}/unknown/${reset}`)
    expect(res.statusCode).toBe(400)
  })
})

describe('POST /api/resend-link', () => {
  it('should resend activation link', async () => {
    const token = await testHelper.signinAsAdmin()

    const payload: movininTypes.ResendLinkPayload = {
      email: USER1_EMAIL,
    }

    let res = await request(app)
      .post('/api/resend-link')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    const user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    user!.verified = true
    await user?.save()
    res = await request(app)
      .post('/api/resend-link')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    payload.email = testHelper.GetRandomEmail()
    res = await request(app)
      .post('/api/resend-link')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    payload.email = USER1_EMAIL
    user!.verified = false
    await user?.save()
    res = await request(app)
      .post('/api/resend-link')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    payload.email = 'unknown'
    res = await request(app)
      .post('/api/resend-link')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('DELETE /api/delete-tokens/:userId', () => {
  it("should delete user's tokens", async () => {
    const token = await testHelper.signinAsAdmin()

    // test failure (unauthenticated)
    let res = await request(app)
      .delete(`/api/delete-tokens/${USER1_ID}`)
    expect(res.statusCode).toBe(403)

    // test success
    let userTokens = await Token.find({ user: USER1_ID })
    expect(userTokens.length).toBeGreaterThan(0)
    res = await request(app)
      .delete(`/api/delete-tokens/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)
    userTokens = await Token.find({ user: USER1_ID })
    expect(userTokens.length).toBe(0)

    // test success (idempotent when no tokens remain)
    res = await request(app)
      .delete(`/api/delete-tokens/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    // test failure (wrong user id)
    res = await request(app)
      .delete('/api/delete-tokens/0')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/sign-in/:type', () => {
  it('should sign in', async () => {
    const payload: movininTypes.SignInPayload = {
      email: USER1_EMAIL,
      password: USER1_PASSWORD,
    }

    let res = await request(app)
      .post(`/api/sign-in/${movininTypes.AppType.Frontend}`)
      .send(payload)
    expect(res.statusCode).toBe(200)
    const cookies = res.headers['set-cookie'] as unknown as string[]
    expect(cookies.length).toBeGreaterThan(1)
    const token = testHelper.getToken(cookies[1])
    expect(token).toBeDefined()

    payload.password = 'wrong-password'
    res = await request(app)
      .post(`/api/sign-in/${movininTypes.AppType.Frontend}`)
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload.password = USER1_PASSWORD
    res = await request(app)
      .post(`/api/sign-in/${movininTypes.AppType.Admin}`)
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload.stayConnected = true
    res = await request(app)
      .post(`/api/sign-in/${movininTypes.AppType.Frontend}`)
      .send(payload)
    expect(res.statusCode).toBe(200)

    payload.stayConnected = false
    payload.mobile = true
    res = await request(app)
      .post(`/api/sign-in/${movininTypes.AppType.Frontend}`)
      .send(payload)
    expect(res.statusCode).toBe(200)

    payload.email = 'unknown'
    res = await request(app)
      .post(`/api/sign-in/${movininTypes.AppType.Frontend}`)
      .send(payload)
    expect(res.statusCode).toBe(400)

    payload.email = undefined
    res = await request(app)
      .post(`/api/sign-in/${movininTypes.AppType.Frontend}`)
      .send(payload)
    expect(res.statusCode).toBe(400)
  })
})

describe('POST /api/social-sign-in/:type', () => {
  it('should sign in', async () => {
    // test failure (google)
    const payload: movininTypes.SignInPayload = {
      email: USER1_EMAIL,
      socialSignInType: movininTypes.SocialSignInType.Google,
      accessToken: testHelper.GetRandromObjectIdAsString(),
    }
    let res = await request(app)
      .post('/api/social-sign-in')
      .send(payload)
    expect(res.statusCode).toBe(400)

    // test failure (facebook)
    payload.socialSignInType = movininTypes.SocialSignInType.Facebook
    res = await request(app)
      .post('/api/social-sign-in')
      .send(payload)
    expect(res.statusCode).toBe(400)

    // test failure (apple)
    payload.socialSignInType = movininTypes.SocialSignInType.Apple
    res = await request(app)
      .post('/api/social-sign-in')
      .send(payload)
    expect(res.statusCode).toBe(400)

    await jest.isolateModulesAsync(async () => {
      jest.unstable_mockModule('axios', () => ({
        default: {
          get: jest.fn(() => Promise.resolve({ data: { success: true } })),
        },
      }))
      const realHelper = await import('../src/utils/authHelper.js')
      jest.unstable_mockModule('../src/utils/authHelper.js', () => ({
        validateAccessToken: jest.fn(() => Promise.resolve(true)),
        encryptJWT: jest.fn(realHelper.encryptJWT),
        decryptJWT: jest.fn(realHelper.decryptJWT),
        isAdmin: jest.fn(realHelper.isAdmin),
        isFrontend: jest.fn(realHelper.isFrontend),
        hashPassword: jest.fn(realHelper.hashPassword)
      }))
      jest.resetModules()
      const env = await import('../src/config/env.config.js')
      const newApp = (await import('../src/app.js')).default
      const dbh = await import('../src/utils/databaseHelper.js')

      await dbh.close()
      await dbh.connect(env.DB_URI, false, false)
      // test success (mobile)
      payload.mobile = true
      res = await request(newApp)
        .post('/api/social-sign-in')
        .send(payload)
      expect(res.statusCode).toBe(200)

      // test success (mobile stay connected)
      payload.mobile = true
      payload.stayConnected = true
      res = await request(newApp)
        .post('/api/social-sign-in')
        .send(payload)
      expect(res.statusCode).toBe(200)

      // test success (mobile new user)
      payload.email = testHelper.GetRandomEmail()
      payload.fullName = 'Random user'
      res = await request(newApp)
        .post('/api/social-sign-in')
        .send(payload)
      expect(res.statusCode).toBe(200)
      await User.deleteOne({ email: payload.email })
      payload.mobile = false
      await dbh.close()
    })

    // test failure (no email)
    payload.email = undefined
    res = await request(app)
      .post('/api/social-sign-in')
      .send(payload)
    expect(res.statusCode).toBe(400)

    // test failure (email not valid)
    payload.email = 'not-valid-email'
    res = await request(app)
      .post('/api/social-sign-in')
      .send(payload)
    expect(res.statusCode).toBe(400)
    payload.email = USER1_EMAIL

    // test failure (no socialSignInType)
    payload.socialSignInType = undefined
    res = await request(app)
      .post('/api/social-sign-in')
      .send(payload)
    expect(res.statusCode).toBe(400)
    payload.socialSignInType = movininTypes.SocialSignInType.Google

    // test failure (no accessToken)
    payload.accessToken = undefined
    res = await request(app)
      .post('/api/social-sign-in')
      .send(payload)
    expect(res.statusCode).toBe(400)
    payload.accessToken = testHelper.GetRandromObjectIdAsString()

    // test failure (no payload)
    res = await request(app)
      .post('/api/social-sign-in')
    expect(res.statusCode).toBe(500)

    // test success (web httpOnly cookie mock)
    await jest.isolateModulesAsync(async () => {
      jest.unstable_mockModule('axios', () => ({
        default: {
          get: jest.fn(() => Promise.resolve({ data: { success: true } })),
        },
      }))
      const realHelper = await import('../src/utils/authHelper.js')
      jest.unstable_mockModule('../src/utils/authHelper.js', () => ({
        validateAccessToken: jest.fn(() => Promise.resolve(true)),
        encryptJWT: jest.fn(realHelper.encryptJWT),
        decryptJWT: jest.fn(realHelper.decryptJWT),
        isAdmin: jest.fn(realHelper.isAdmin),
        isFrontend: jest.fn(realHelper.isFrontend),
        getAuthCookieName: jest.fn(realHelper.getAuthCookieName),
        hashPassword: jest.fn(realHelper.hashPassword),
      }))
      jest.resetModules()
      const env = await import('../src/config/env.config.js')
      const newApp = (await import('../src/app.js')).default
      const dbh = await import('../src/utils/databaseHelper.js')

      await dbh.close()
      await dbh.connect(env.DB_URI, false, false)

      const payload: movininTypes.SignInPayload = {
        email: USER1_EMAIL,
        socialSignInType: movininTypes.SocialSignInType.Google,
        accessToken: testHelper.GetRandromObjectIdAsString(),
      }

      res = await request(newApp)
        .post('/api/social-sign-in')
        .send(payload)
      expect(res.statusCode).toBe(200)

      await dbh.close()
    })
  })
})

describe('POST /api/sign-out', () => {
  it('should sign out', async () => {
    const res = await request(app)
      .post('/api/sign-out')
      .set('Cookie', [`${env.X_ACCESS_TOKEN}=${nanoid()};`])

    expect(res.statusCode).toBe(200)
    const cookies = res.headers['set-cookie'] as unknown as string[]
    expect(cookies.length).toBe(1)
    expect(cookies[0]).toContain(`${env.X_ACCESS_TOKEN}=;`)
  })
})

describe('POST /api/create-push-token/:userId/:token', () => {
  it('should create push token', async () => {
    const token = await testHelper.signinAsAdmin()

    let pushToken = nanoid()
    let res = await request(app)
      .post(`/api/create-push-token/${USER1_ID}/${pushToken}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)
    let pushNotifiation = await PushToken.findOne({ user: USER1_ID, token: pushToken })
    expect(pushNotifiation).not.toBeNull()

    pushToken = nanoid()
    res = await request(app)
      .post(`/api/create-push-token/${USER1_ID}/${pushToken}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)
    pushNotifiation = await PushToken.findOne({ user: USER1_ID, token: pushToken })
    expect(pushNotifiation).toBeNull()

    res = await request(app)
      .post(`/api/create-push-token/0/${pushToken}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('GET /api/push-token/:userId', () => {
  it('should get push token', async () => {
    const token = await testHelper.signinAsAdmin()

    let res = await request(app)
      .get(`/api/push-token/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)
    expect(res.body.length).toBeGreaterThan(1)

    res = await request(app)
      .get(`/api/push-token/${testHelper.GetRandromObjectIdAsString()}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .get('/api/push-token/0')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/delete-push-token/:userId', () => {
  it('should delete push token', async () => {
    const token = await testHelper.signinAsAdmin()

    let pushNotifiations = await PushToken.find({ user: USER1_ID })
    expect(pushNotifiations.length).toBeGreaterThan(0)

    let res = await request(app)
      .post(`/api/delete-push-token/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    pushNotifiations = await PushToken.find({ user: USER1_ID })
    expect(pushNotifiations.length).toBe(0)

    res = await request(app)
      .post('/api/delete-push-token/0')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/validate-email', () => {
  it('should validate email', async () => {
    const payload: movininTypes.ValidateEmailPayload = {
      email: USER1_EMAIL,
    }
    let res = await request(app)
      .post('/api/validate-email')
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload.email = testHelper.GetRandomEmail()
    res = await request(app)
      .post('/api/validate-email')
      .send(payload)
    expect(res.statusCode).toBe(200)

    payload.email = 'unkown'
    res = await request(app)
      .post('/api/validate-email')
      .send(payload)
    expect(res.statusCode).toBe(400)
  })
})

describe('POST /api/validate-access-token', () => {
  it('should validate access token', async () => {
    let token = await testHelper.signinAsAdmin()

    // test success
    let res = await request(app)
      .post('/api/validate-access-token')
      .set(env.X_ACCESS_TOKEN, token)

    expect(res.statusCode).toBe(200)

    // test failure (unauthorized)
    res = await request(app)
      .post('/api/validate-access-token')
      .set(env.X_ACCESS_TOKEN, nanoid())
    expect(res.statusCode).toBe(401)

    // test failure (user not found)
    const payload: authHelper.SessionData = { id: testHelper.GetRandromObjectIdAsString() }
    token = await authHelper.encryptJWT(payload, true)
    res = await request(app)
      .post('/api/validate-access-token')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(401)

    // test failure (forbidden)
    await testHelper.signout(token)
    res = await request(app)
      .post('/api/validate-access-token')
    expect(res.statusCode).toBe(403)
  })
})

describe('POST /api/update-user', () => {
  it('should update user', async () => {
    const token = await testHelper.signinAsAdmin()

    const payload: movininTypes.UpdateUserPayload = {
      _id: USER1_ID,
      fullName: 'user1-1',
      birthDate: new Date(1993, 5, 25),
      phone: '09090908',
      location: 'location1-1',
      bio: 'bio1-1',
      type: movininTypes.UserType.Agency,
      payLater: false,
    }
    let res = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    let user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.type).toBe(movininTypes.UserType.Agency)
    expect(user?.fullName).toBe(payload.fullName)
    expect(user?.birthDate).toStrictEqual(payload.birthDate)
    expect(user?.phone).toBe(payload.phone)
    expect(user?.location).toBe(payload.location)
    expect(user?.bio).toBe(payload.bio)
    expect(user?.payLater).toBeFalsy()

    const { fullName, payLater } = (user!)
    payload!.fullName = ''
    payload!.birthDate = undefined
    payload!.type = undefined
    payload.payLater = undefined
    res = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.type).toBe(movininTypes.UserType.Agency)
    expect(user?.fullName).toBe(fullName)
    expect(user?.birthDate).toBeUndefined()
    expect(user?.phone).toBe(payload.phone)
    expect(user?.location).toBe(payload.location)
    expect(user?.bio).toBe(payload.bio)
    expect(user?.payLater).toBe(payLater)

    payload._id = testHelper.GetRandromObjectIdAsString()
    res = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload._id = USER1_ID
    payload.enableEmailNotifications = false
    res = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.enableEmailNotifications).toBeFalsy()

    payload._id = '0'
    res = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('User update and password authorization security', () => {
  const agencyEmail = testHelper.GetRandomEmail()
  const managedUserEmail = testHelper.GetRandomEmail()
  const otherUserEmail = testHelper.GetRandomEmail()
  let agencyId: string
  let managedUserId: string
  let otherUserId: string
  let managedUserPasswordHash: string

  beforeAll(async () => {
    agencyId = await testHelper.createAgency(agencyEmail, 'User Authorization Test Agency')
    managedUserPasswordHash = await authHelper.hashPassword(testHelper.PASSWORD)

    const managedUser = new User({
      email: managedUserEmail,
      fullName: 'Managed User',
      language: testHelper.LANGUAGE,
      password: managedUserPasswordHash,
      type: movininTypes.UserType.User,
      agency: agencyId,
      verified: true,
      active: true,
      blacklisted: false,
    })
    await managedUser.save()
    managedUserId = managedUser._id.toString()

    const otherUser = new User({
      email: otherUserEmail,
      fullName: 'Other User',
      language: testHelper.LANGUAGE,
      password: managedUserPasswordHash,
      type: movininTypes.UserType.User,
    })
    await otherUser.save()
    otherUserId = otherUser._id.toString()
  })

  afterAll(async () => {
    await User.deleteMany({ _id: { $in: [managedUserId, otherUserId] } })
    await testHelper.deleteAgency(agencyId)
  })

  const setAvatar = async (userId: string) => {
    const filename = `${userId}_${nanoid()}.jpg`
    await asyncFs.copyFile(AVATAR1_PATH, path.join(env.CDN_USERS, filename))
    const user = await User.findById(userId)
    expect(user).not.toBeNull()
    user!.avatar = filename
    await user!.save()
    return filename
  }

  const removeAvatarFile = async (filename: string) => {
    const filepath = path.join(env.CDN_USERS, filename)
    if (await helper.pathExists(filepath)) {
      await asyncFs.unlink(filepath)
    }
  }

  it('allows users to update and delete their own avatars', async () => {
    const userToken = await testHelper.generateToken(otherUserId)
    const originalFilename = await setAvatar(otherUserId)
    let updatedFilename: string | undefined

    try {
      let response = await request(app)
        .post(`/api/update-avatar/${otherUserId}`)
        .set(env.X_ACCESS_TOKEN, userToken)
        .attach('image', AVATAR2_PATH)
      expect(response.statusCode).toBe(200)
      updatedFilename = response.body as string
      let user = await User.findById(otherUserId)
      expect(user?.avatar).toBe(updatedFilename)
      expect(await helper.pathExists(path.join(env.CDN_USERS, updatedFilename))).toBe(true)
      expect(await helper.pathExists(path.join(env.CDN_USERS, originalFilename))).toBe(false)

      response = await request(app)
        .post(`/api/delete-avatar/${otherUserId}`)
        .set(env.X_ACCESS_TOKEN, userToken)
      expect(response.statusCode).toBe(200)
      user = await User.findById(otherUserId)
      expect(user?.avatar).toBeUndefined()
      expect(await helper.pathExists(path.join(env.CDN_USERS, updatedFilename))).toBe(false)
    } finally {
      await removeAvatarFile(originalFilename)
      if (updatedFilename) {
        await removeAvatarFile(updatedFilename)
      }
      const user = await User.findById(otherUserId)
      if (user) {
        user.avatar = undefined
        await user.save()
      }
    }
  })

  it('prevents users from updating or deleting another user avatar without side effects', async () => {
    const userToken = await testHelper.generateToken(otherUserId)
    const victimFilename = await setAvatar(managedUserId)

    try {
      let response = await request(app)
        .post(`/api/update-avatar/${managedUserId}`)
        .set(env.X_ACCESS_TOKEN, userToken)
        .attach('image', AVATAR2_PATH)
      expect(response.statusCode).toBe(403)
      let victim = await User.findById(managedUserId)
      expect(victim?.avatar).toBe(victimFilename)
      expect(await helper.pathExists(path.join(env.CDN_USERS, victimFilename))).toBe(true)

      response = await request(app)
        .post(`/api/delete-avatar/${managedUserId}`)
        .set(env.X_ACCESS_TOKEN, userToken)
      expect(response.statusCode).toBe(403)
      victim = await User.findById(managedUserId)
      expect(victim?.avatar).toBe(victimFilename)
      expect(await helper.pathExists(path.join(env.CDN_USERS, victimFilename))).toBe(true)
    } finally {
      await removeAvatarFile(victimFilename)
      const victim = await User.findById(managedUserId)
      if (victim) {
        victim.avatar = undefined
        await victim.save()
      }
    }
  })

  it('allows agencies to manage their own and linked user avatars only', async () => {
    const agencyToken = await testHelper.generateToken(agencyId)
    const agencyFilename = await setAvatar(agencyId)
    const managedFilename = await setAvatar(managedUserId)
    let agencyUpdatedFilename: string | undefined
    let managedUpdatedFilename: string | undefined

    try {
      let response = await request(app)
        .post(`/api/update-avatar/${agencyId}`)
        .set(env.X_ACCESS_TOKEN, agencyToken)
        .attach('image', AVATAR2_PATH)
      expect(response.statusCode).toBe(200)
      agencyUpdatedFilename = response.body as string

      response = await request(app)
        .post(`/api/update-avatar/${managedUserId}`)
        .set(env.X_ACCESS_TOKEN, agencyToken)
        .attach('image', AVATAR2_PATH)
      expect(response.statusCode).toBe(200)
      managedUpdatedFilename = response.body as string

      response = await request(app)
        .post(`/api/delete-avatar/${managedUserId}`)
        .set(env.X_ACCESS_TOKEN, agencyToken)
      expect(response.statusCode).toBe(200)
      const managedUser = await User.findById(managedUserId)
      expect(managedUser?.avatar).toBeUndefined()
      expect(await helper.pathExists(path.join(env.CDN_USERS, managedUpdatedFilename))).toBe(false)

      response = await request(app)
        .post(`/api/delete-avatar/${otherUserId}`)
        .set(env.X_ACCESS_TOKEN, agencyToken)
      expect(response.statusCode).toBe(403)
      const otherUser = await User.findById(otherUserId)
      expect(otherUser?.avatar).toBeUndefined()
    } finally {
      for (const filename of [agencyFilename, managedFilename, agencyUpdatedFilename, managedUpdatedFilename]) {
        if (filename) {
          await removeAvatarFile(filename)
        }
      }
      const agency = await User.findById(agencyId)
      if (agency) {
        agency.avatar = undefined
        await agency.save()
      }
      const managedUser = await User.findById(managedUserId)
      if (managedUser) {
        managedUser.avatar = undefined
        await managedUser.save()
      }
    }
  })

  it('allows administrators to update and delete another account avatar', async () => {
    const adminToken = await testHelper.generateToken(testHelper.getAdminUserId())
    const originalFilename = await setAvatar(otherUserId)
    let updatedFilename: string | undefined

    try {
      let response = await request(app)
        .post(`/api/update-avatar/${otherUserId}`)
        .set(env.X_ACCESS_TOKEN, adminToken)
        .attach('image', AVATAR2_PATH)
      expect(response.statusCode).toBe(200)
      updatedFilename = response.body as string

      response = await request(app)
        .post(`/api/delete-avatar/${otherUserId}`)
        .set(env.X_ACCESS_TOKEN, adminToken)
      expect(response.statusCode).toBe(200)
      const user = await User.findById(otherUserId)
      expect(user?.avatar).toBeUndefined()
    } finally {
      await removeAvatarFile(originalFilename)
      if (updatedFilename) {
        await removeAvatarFile(updatedFilename)
      }
      const user = await User.findById(otherUserId)
      if (user) {
        user.avatar = undefined
        await user.save()
      }
    }
  })

  it('rejects unauthenticated avatar changes and preserves not-found responses', async () => {
    let response = await request(app)
      .post(`/api/update-avatar/${managedUserId}`)
      .attach('image', AVATAR2_PATH)
    expect(response.statusCode).toBe(403)

    response = await request(app)
      .post(`/api/delete-avatar/${managedUserId}`)
    expect(response.statusCode).toBe(403)

    const userToken = await testHelper.generateToken(otherUserId)
    const missingUserId = testHelper.GetRandromObjectIdAsString()
    response = await request(app)
      .post(`/api/update-avatar/${missingUserId}`)
      .set(env.X_ACCESS_TOKEN, userToken)
      .attach('image', AVATAR2_PATH)
    expect(response.statusCode).toBe(204)

    response = await request(app)
      .post(`/api/delete-avatar/${missingUserId}`)
      .set(env.X_ACCESS_TOKEN, userToken)
    expect(response.statusCode).toBe(204)
  })

  it('denies agency access to admin accounts while allowing agency-managed user password resets', async () => {
    const agencyToken = await testHelper.generateToken(agencyId)
    const newPassword = 'Agency-Managed-Reset-Password!'

    let response = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, agencyToken)
      .send({
        _id: testHelper.getAdminUserId(),
        password: '',
        newPassword,
        strict: false,
      })
    expect(response.statusCode).toBe(403)

    response = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, agencyToken)
      .send({
        _id: managedUserId,
        password: '',
        newPassword,
        strict: false,
      })
    expect(response.statusCode).toBe(200)
    const managedUser = await User.findById(managedUserId)
    expect(await bcrypt.compare(newPassword, managedUser!.password!)).toBe(true)
  })

  // eslint-disable-next-line jest/no-disabled-tests
  describe.skip('Self-service password changes', () => {
    it('requires current password for self-service changes and prevents users changing another account', async () => {
      const userToken = await testHelper.generateToken(otherUserId)
      const newPassword = 'Self-Service-Password!'

      let response = await request(app)
        .post('/api/change-password')
        .set(env.X_ACCESS_TOKEN, userToken)
        .send({
          _id: otherUserId,
          password: 'incorrect-current-password',
          newPassword,
          strict: false,
        })
      expect(response.statusCode).toBe(204)
      let otherUser = await User.findById(otherUserId)
      expect(await bcrypt.compare(testHelper.PASSWORD, otherUser!.password!)).toBe(true)

      response = await request(app)
        .post('/api/change-password')
        .set(env.X_ACCESS_TOKEN, userToken)
        .send({
          _id: managedUserId,
          password: testHelper.PASSWORD,
          newPassword,
          strict: false,
        })
      expect(response.statusCode).toBe(403)

      response = await request(app)
        .post('/api/change-password')
        .set(env.X_ACCESS_TOKEN, userToken)
        .send({
          _id: otherUserId,
          password: testHelper.PASSWORD,
          newPassword,
          strict: false,
        })
      expect(response.statusCode).toBe(200)
      otherUser = await User.findById(otherUserId)
      expect(await bcrypt.compare(newPassword, otherUser!.password!)).toBe(true)
    })
  })

  it('limits agency profile updates to managed users and blocks lower-privilege security fields', async () => {
    const agencyToken = await testHelper.generateToken(agencyId)
    let response = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, agencyToken)
      .send({
        _id: testHelper.getAdminUserId(),
        fullName: 'Compromised Admin',
        blacklisted: true,
      })
    expect(response.statusCode).toBe(403)

    response = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, agencyToken)
      .send({
        _id: managedUserId,
        fullName: 'Updated Managed User',
        type: movininTypes.UserType.Admin,
        blacklisted: true,
        verified: false,
        active: false,
        agency: testHelper.GetRandromObjectIdAsString(),
        roles: ['admin'],
        permissions: ['manage-users'],
      })
    expect(response.statusCode).toBe(200)
    let managedUser = await User.findById(managedUserId)
    expect(managedUser?.fullName).toBe('Updated Managed User')
    expect(managedUser?.type).toBe(movininTypes.UserType.User)
    expect(managedUser?.blacklisted).toBe(true)
    expect(managedUser?.verified).toBe(true)
    expect(managedUser?.active).toBe(true)
    expect(managedUser?.agency?.toString()).toBe(agencyId)

    const userToken = await testHelper.generateToken(otherUserId)
    response = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, userToken)
      .send({
        _id: managedUserId,
        fullName: 'Unauthorized Update',
      })
    expect(response.statusCode).toBe(403)

    response = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, userToken)
      .send({
        _id: otherUserId,
        type: movininTypes.UserType.Admin,
        blacklisted: true,
        verified: false,
        active: false,
        agency: agencyId,
        roles: ['admin'],
        permissions: ['manage-users'],
      })
    expect(response.statusCode).toBe(200)
    managedUser = await User.findById(otherUserId)
    expect(managedUser?.type).toBe(movininTypes.UserType.User)
    expect(managedUser?.blacklisted).toBe(false)
    expect(managedUser?.verified).toBe(false)
    expect(managedUser?.active).toBe(false)
    expect(managedUser?.agency).toBeUndefined()
  })

  it('preserves administrative password reset and account-update capabilities', async () => {
    const adminToken = await testHelper.signinAsAdmin()
    const newPassword = 'Administrator-Reset-Password!'
    const target = await User.findById(otherUserId)
    expect(target).not.toBeNull()

    let response = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, adminToken)
      .send({
        _id: otherUserId,
        password: '',
        newPassword,
        strict: false,
      })
    expect(response.statusCode).toBe(200)
    let otherUser = await User.findById(otherUserId)
    expect(await bcrypt.compare(newPassword, otherUser!.password!)).toBe(true)

    response = await request(app)
      .post('/api/update-user')
      .set(env.X_ACCESS_TOKEN, adminToken)
      .send({
        _id: otherUserId,
        type: movininTypes.UserType.Agency,
        blacklisted: true,
      })
    expect(response.statusCode).toBe(200)
    otherUser = await User.findById(otherUserId)
    expect(otherUser?.type).toBe(movininTypes.UserType.Agency)
    expect(otherUser?.blacklisted).toBe(true)

    await testHelper.signout(adminToken)
  })
})

describe('POST /api/update-email-notifications', () => {
  it('should update email notifications setting', async () => {
    const token = await testHelper.signinAsAdmin()

    let user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.enableEmailNotifications).toBeFalsy()
    const payload: movininTypes.UpdateEmailNotificationsPayload = {
      _id: USER1_ID,
      enableEmailNotifications: true,
    }
    let res = await request(app)
      .post('/api/update-email-notifications')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.enableEmailNotifications).toBeTruthy()

    payload._id = testHelper.GetRandromObjectIdAsString()
    res = await request(app)
      .post('/api/update-email-notifications')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload._id = '0'
    res = await request(app)
      .post('/api/update-email-notifications')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/update-language', () => {
  it("should update user's language", async () => {
    const token = await testHelper.signinAsAdmin()

    let user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.language).toBe(testHelper.LANGUAGE)
    const payload: movininTypes.UpdateLanguagePayload = {
      id: USER1_ID,
      language: 'fr',
    }
    let res = await request(app)
      .post('/api/update-language')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.language).toBe(payload.language)

    payload.id = testHelper.GetRandromObjectIdAsString()
    res = await request(app)
      .post('/api/update-language')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload.id = '0'
    res = await request(app)
      .post('/api/update-language')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('GET /api/user/:id', () => {
  it('should get a user', async () => {
    const token = await testHelper.signinAsAdmin()

    let res = await request(app)
      .get(`/api/user/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)
    expect(res.body.email).toBe(USER1_EMAIL)

    res = await request(app)
      .get(`/api/user/${testHelper.GetRandromObjectIdAsString()}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .get('/api/user/0')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })

  it('omits customerId and restricts birthDate and cross-tenant access for agencys', async () => {
    const agency1Id = await testHelper.createAgency(testHelper.GetRandomEmail(), 'GetUser Agency 1')
    const agency2Id = await testHelper.createAgency(testHelper.GetRandomEmail(), 'GetUser Agency 2')

    const agencyBirthDate = new Date(1985, 2, 10)
    await User.findByIdAndUpdate(agency1Id, {
      birthDate: agencyBirthDate,
      customerId: `cus_${nanoid()}`,
    })

    const ownBirthDate = new Date(1990, 4, 15)
    const ownCustomerId = `cus_${nanoid()}`
    const ownUser = new User({
      email: testHelper.GetRandomEmail(),
      fullName: 'GetUser Agency 1 Customer',
      language: testHelper.LANGUAGE,
      type: movininTypes.UserType.User,
      agency: agency1Id,
      birthDate: ownBirthDate,
      customerId: ownCustomerId,
    })
    await ownUser.save()

    const otherUser = new User({
      email: testHelper.GetRandomEmail(),
      fullName: 'GetUser Agency 2 Customer',
      language: testHelper.LANGUAGE,
      type: movininTypes.UserType.User,
      agency: agency2Id,
      birthDate: new Date(1988, 1, 2),
      customerId: `cus_${nanoid()}`,
    })
    await otherUser.save()

    const agency1Token = await testHelper.generateToken(agency1Id)
    const adminToken = await testHelper.signinAsAdmin()

    try {
      // Agency reading self: birthDate returned, customerId omitted
      let res = await request(app)
        .get(`/api/user/${agency1Id}`)
        .set(env.X_ACCESS_TOKEN, agency1Token)
      expect(res.statusCode).toBe(200)
      expect(res.body).not.toHaveProperty('customerId')
      expect(res.body.birthDate).toBe(agencyBirthDate.toISOString())

      // Agency reading own user: birthDate returned, customerId omitted
      res = await request(app)
        .get(`/api/user/${ownUser._id.toString()}`)
        .set(env.X_ACCESS_TOKEN, agency1Token)
      expect(res.statusCode).toBe(200)
      expect(res.body).not.toHaveProperty('customerId')
      expect(res.body.birthDate).toBe(ownBirthDate.toISOString())

      // Agency reading another agency or its user: rejected with 403
      res = await request(app)
        .get(`/api/user/${agency2Id}`)
        .set(env.X_ACCESS_TOKEN, agency1Token)
      expect(res.statusCode).toBe(403)

      res = await request(app)
        .get(`/api/user/${otherUser._id.toString()}`)
        .set(env.X_ACCESS_TOKEN, agency1Token)
      expect(res.statusCode).toBe(403)

      // Admin reading agency's user: both birthDate and customerId returned
      res = await request(app)
        .get(`/api/user/${ownUser._id.toString()}`)
        .set(env.X_ACCESS_TOKEN, adminToken)
      expect(res.statusCode).toBe(200)
      expect(res.body.customerId).toBe(ownCustomerId)
      expect(res.body.birthDate).toBe(ownBirthDate.toISOString())
    } finally {
      await testHelper.signout(adminToken)
      await User.deleteMany({ _id: { $in: [ownUser._id, otherUser._id] } })
      await testHelper.deleteAgency(agency1Id)
      await testHelper.deleteAgency(agency2Id)
    }
  })
})

describe('POST /api/create-avatar', () => {
  it("should create user's avatar", async () => {
    const token = await testHelper.signinAsAdmin()

    let res = await request(app)
      .post('/api/create-avatar')
      .set(env.X_ACCESS_TOKEN, token)
      .attach('image', AVATAR1_PATH)
    expect(res.statusCode).toBe(200)
    const filename = res.body as string
    const filePath = path.resolve(env.CDN_TEMP_USERS, filename)
    const avatarExists = await helper.pathExists(filePath)
    expect(avatarExists).toBeTruthy()
    await asyncFs.unlink(filePath)

    res = await request(app)
      .post('/api/create-avatar')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/update-avatar/:userId', () => {
  it("should update user's avatar", async () => {
    const token = await testHelper.signinAsAdmin()

    let res = await request(app)
      .post(`/api/update-avatar/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
      .attach('image', AVATAR2_PATH)
    expect(res.statusCode).toBe(200)
    const filename = res.body as string
    let avatarExists = await helper.pathExists(path.resolve(env.CDN_USERS, filename))
    expect(avatarExists).toBeTruthy()
    const user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.avatar).toBeDefined()
    expect(user?.avatar).not.toBeNull()

    user!.avatar = undefined
    await user?.save()
    res = await request(app)
      .post(`/api/update-avatar/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
      .attach('image', AVATAR2_PATH)
    expect(res.statusCode).toBe(200)
    avatarExists = await helper.pathExists(path.resolve(env.CDN_USERS, filename))
    expect(avatarExists).toBeTruthy()

    user!.avatar = `${nanoid()}.jpg`
    await user?.save()
    res = await request(app)
      .post(`/api/update-avatar/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
      .attach('image', AVATAR2_PATH)
    expect(res.statusCode).toBe(200)
    avatarExists = await helper.pathExists(path.resolve(env.CDN_USERS, filename))
    expect(avatarExists).toBeTruthy()

    res = await request(app)
      .post(`/api/update-avatar/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .post(`/api/update-avatar/${testHelper.GetRandromObjectIdAsString()}`)
      .set(env.X_ACCESS_TOKEN, token)
      .attach('image', AVATAR2_PATH)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .post('/api/update-avatar/0')
      .set(env.X_ACCESS_TOKEN, token)
      .attach('image', AVATAR2_PATH)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/delete-avatar/:userId', () => {
  it("should delete user's avatar", async () => {
    const token = await testHelper.signinAsAdmin()

    let user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.avatar).toBeDefined()
    expect(user?.avatar).not.toBeNull()
    const filePath = path.join(env.CDN_USERS, user?.avatar as string)
    let avatarExists = await helper.pathExists(filePath)
    expect(avatarExists).toBeTruthy()
    let res = await request(app)
      .post(`/api/delete-avatar/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)
    avatarExists = await helper.pathExists(filePath)
    expect(avatarExists).toBeFalsy()
    user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    expect(user?.avatar).toBeUndefined()

    user!.avatar = undefined
    await user?.save()
    res = await request(app)
      .post(`/api/delete-avatar/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    user!.avatar = `${nanoid()}.jpg`
    await user?.save()
    res = await request(app)
      .post(`/api/delete-avatar/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    res = await request(app)
      .post(`/api/delete-avatar/${testHelper.GetRandromObjectIdAsString()}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .post('/api/delete-avatar/0')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/delete-temp-avatar/:avatar', () => {
  it('should delete temporary avatar', async () => {
    const token = await testHelper.signinAsAdmin()

    const tempAvatar = path.join(env.CDN_TEMP_USERS, AVATAR1)
    if (!(await helper.pathExists(tempAvatar))) {
      await asyncFs.copyFile(AVATAR1_PATH, tempAvatar)
    }
    let res = await request(app)
      .post(`/api/delete-temp-avatar/${AVATAR1}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)
    const tempImageExists = await helper.pathExists(tempAvatar)
    expect(tempImageExists).toBeFalsy()

    res = await request(app)
      .post('/api/delete-temp-avatar/unknown.jpg')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/change-password', () => {
  it('should change password', async () => {
    const token = await testHelper.signinAsAdmin()

    const newPassword = `#${testHelper.PASSWORD}#`

    const payload: movininTypes.ChangePasswordPayload = {
      _id: USER1_ID,
      password: USER1_PASSWORD,
      newPassword,
      strict: true,
    }
    let res = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    payload.password = newPassword
    payload.newPassword = USER1_PASSWORD
    payload.strict = false
    res = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    payload.strict = true
    payload.password = ''
    res = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload.password = 'wrong-password'
    res = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload._id = testHelper.GetRandromObjectIdAsString()
    res = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(204)

    const user = await User.findById(USER1_ID)
    expect(user).not.toBeNull()
    const password = user?.password
    user!.password = undefined
    await user?.save()
    payload._id = USER1_ID
    res = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(204)
    user!.password = password
    await user?.save()

    payload._id = '0'
    res = await request(app)
      .post('/api/change-password')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/check-password', () => {
  it('should check password', async () => {
    const token = await testHelper.signinAsAdmin()

    // good password
    let res = await request(app)
      .post('/api/check-password')
      .send({ _id: USER1_ID, password: USER1_PASSWORD })
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    // wrong password
    res = await request(app)
      .post('/api/check-password')
      .send({ _id: USER1_ID, password: 'wrong-password' })
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    // user.password undefined
    res = await request(app)
      .post('/api/check-password')
      .send({ _id: USER2_ID, password: 'some-password' })
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    // user not found
    res = await request(app)
      .post('/api/check-password')
      .send({ _id: testHelper.GetRandromObjectIdAsString(), password: 'some-password' })
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    // wrong user id
    res = await request(app)
      .post('/api/check-password')
      .send({ _id: '0', password: 'some-password' })
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })

  it('should forbid a regular user from checking another user password', async () => {
    const userToken = await testHelper.signinAsUser()

    const res = await request(app)
      .post('/api/check-password')
      .send({ _id: USER1_ID, password: USER1_PASSWORD })
      .set(env.X_ACCESS_TOKEN, userToken)
    expect(res.statusCode).toBe(403)

    await testHelper.signout(userToken)
  })

  it('should allow a regular user to check their own password', async () => {
    const userToken = await testHelper.signinAsUser()

    const res = await request(app)
      .post('/api/check-password')
      .send({ _id: testHelper.getUserId(), password: testHelper.PASSWORD })
      .set(env.X_ACCESS_TOKEN, userToken)
    expect(res.statusCode).toBe(200)

    await testHelper.signout(userToken)
  })
})

describe('POST /api/users/:page/:size', () => {
  it('should get users', async () => {
    const token = await testHelper.signinAsAdmin()

    const payload: movininTypes.GetUsersBody = {
      user: testHelper.getAdminUserId(),
      types: [movininTypes.UserType.Admin, movininTypes.UserType.Agency, movininTypes.UserType.User],
    }
    let res = await request(app)
      .post(`/api/users/${testHelper.PAGE}/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body[0].resultData.length).toBeGreaterThan(3)

    payload.user = ''
    res = await request(app)
      .post(`/api/users/${testHelper.PAGE}/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body[0].resultData.length).toBeGreaterThan(3)

    res = await request(app)
      .post(`/api/users/unknown/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })

  it('scopes agency user listing to own users and self, strips PII payment fields, and preserves birthDate/customerId on update', async () => {
    const agency1Id = await testHelper.createAgency(testHelper.GetRandomEmail(), 'Agency 1')
    const agency2Id = await testHelper.createAgency(testHelper.GetRandomEmail(), 'Agency 2')

    const ownBirthDate = new Date(1990, 4, 15)
    const ownCustomerId = `cus_${nanoid()}`
    const ownUser = new User({
      email: testHelper.GetRandomEmail(),
      fullName: 'Agency 1 Customer',
      language: testHelper.LANGUAGE,
      type: movininTypes.UserType.User,
      agency: agency1Id,
      birthDate: ownBirthDate,
      customerId: ownCustomerId,
    })
    await ownUser.save()

    const otherUser = new User({
      email: testHelper.GetRandomEmail(),
      fullName: 'Agency 2 Customer',
      language: testHelper.LANGUAGE,
      type: movininTypes.UserType.User,
      agency: agency2Id,
      birthDate: new Date(1988, 1, 2),
      customerId: `cus_${nanoid()}`,
    })
    await otherUser.save()

    const agency1Token = await testHelper.generateToken(agency1Id)
    const regularUserToken = await testHelper.generateToken(ownUser._id.toString())

    try {
      // Agency requesting all types only gets itself and its own customers
      let res = await request(app)
        .post(`/api/users/${testHelper.PAGE}/100`)
        .set(env.X_ACCESS_TOKEN, agency1Token)
        .send({
          types: [movininTypes.UserType.Admin, movininTypes.UserType.Agency, movininTypes.UserType.User],
        })
      expect(res.statusCode).toBe(200)
      const resultData = res.body[0].resultData as Array<Record<string, unknown>>
      const returnedIds = resultData.map((u) => String(u._id))

      expect(returnedIds).toContain(agency1Id)
      expect(returnedIds).toContain(ownUser._id.toString())
      expect(returnedIds).not.toContain(agency2Id)
      expect(returnedIds).not.toContain(otherUser._id.toString())
      expect(returnedIds).not.toContain(testHelper.getAdminUserId())

      // birthDate and customerId must not be exposed to agencys
      for (const item of resultData) {
        expect(item).not.toHaveProperty('birthDate')
        expect(item).not.toHaveProperty('customerId')
      }

      // Agency requesting only Admin type receives no results
      res = await request(app)
        .post(`/api/users/${testHelper.PAGE}/100`)
        .set(env.X_ACCESS_TOKEN, agency1Token)
        .send({
          types: [movininTypes.UserType.Admin],
        })
      expect(res.statusCode).toBe(200)
      expect(res.body[0].resultData).toHaveLength(0)

      // Regular user is rejected
      res = await request(app)
        .post(`/api/users/${testHelper.PAGE}/10`)
        .set(env.X_ACCESS_TOKEN, regularUserToken)
        .send({
          types: [movininTypes.UserType.User],
        })
      expect(res.statusCode).toBe(403)

      // Agency updating own user without birthDate/customerId preserves both fields
      res = await request(app)
        .post('/api/update-user')
        .set(env.X_ACCESS_TOKEN, agency1Token)
        .send({
          _id: ownUser._id.toString(),
          fullName: 'Agency 1 Customer Updated',
          phone: '01020304',
          location: 'Updated Location',
          bio: 'Updated Bio',
          birthDate: ownBirthDate,
        })
      expect(res.statusCode).toBe(200)
      const updatedOwnUser = await User.findById(ownUser._id)
      expect(updatedOwnUser?.fullName).toBe('Agency 1 Customer Updated')
      expect(updatedOwnUser?.birthDate).toStrictEqual(ownBirthDate)
      expect(updatedOwnUser?.customerId).toBe(ownCustomerId)

      // Agency cannot update another agency's user
      res = await request(app)
        .post('/api/update-user')
        .set(env.X_ACCESS_TOKEN, agency1Token)
        .send({
          _id: otherUser._id.toString(),
          fullName: 'Unauthorized Update',
          phone: '',
          location: '',
          bio: '',
        })
      expect(res.statusCode).toBe(403)
    } finally {
      await User.deleteMany({ _id: { $in: [ownUser._id, otherUser._id] } })
      await testHelper.deleteAgency(agency1Id)
      await testHelper.deleteAgency(agency2Id)
    }
  })
})

describe('GET /api/has-password/:id', () => {
  it('should get users', async () => {
    const token = await testHelper.signinAsAdmin()

    // test success
    let res = await request(app)
      .get(`/api/has-password/${USER1_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    // test success (user not found)
    res = await request(app)
      .get(`/api/has-password/${testHelper.GetRandromObjectIdAsString()}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    // test failure (wrong user id)
    res = await request(app)
      .get('/api/has-password/wrong-id')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/delete-users', () => {
  it('should delete users', async () => {
    const token = await testHelper.signinAsAdmin()

    let payload: string[] = [USER1_ID, USER2_ID, ADMIN_ID]
    const user1 = await User.findById(USER1_ID)
    user1!.avatar = `${nanoid()}.jpg`
    await user1?.save()
    let users = await User.find({ _id: { $in: payload } })
    expect(users.length).toBe(2)
    let res = await request(app)
      .post('/api/delete-users')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    users = await User.find({ _id: { $in: payload } })
    expect(users.length).toBe(0)

    payload = [testHelper.GetRandromObjectIdAsString()]
    res = await request(app)
      .post('/api/delete-users')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    const agencyName = testHelper.getAgencyName()
    const agencyId = await testHelper.createAgency(`${agencyName}@test.movinin.io`, agencyName)
    const locationId = await testHelper.createLocation('Location 1 EN', 'Location 1 FR')
    const mainImageName = 'main1.jpg'
    const mainImagePath = path.resolve(__dirname, `./img/${mainImageName}`)
    const mainImage = path.join(env.CDN_PROPERTIES, mainImageName)
    if (!(await helper.pathExists(mainImage))) {
      await asyncFs.copyFile(mainImagePath, mainImage)
    }
    const additionalImage1Name = 'additional1-1.jpg'
    const additionalImage1Path = path.resolve(__dirname, `./img/${additionalImage1Name}`)
    const additionalImage1 = path.join(env.CDN_PROPERTIES, additionalImage1Name)
    if (!(await helper.pathExists(additionalImage1))) {
      await asyncFs.copyFile(additionalImage1Path, additionalImage1)
    }
    const additionalImage2Name = 'additional1-2.jpg'
    const additionalImage2Path = path.resolve(__dirname, `./img/${additionalImage2Name}`)
    const additionalImage2 = path.join(env.CDN_PROPERTIES, additionalImage2Name)
    if (!(await helper.pathExists(additionalImage2))) {
      await asyncFs.copyFile(additionalImage2Path, additionalImage2)
    }
    let property = new Property({
      name: 'Beautiful House in Detroit',
      agency: agencyId,
      type: movininTypes.PropertyType.House,
      description: '<p>Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium rem aperiam, veritatis et quasi.</p>',
      image: mainImageName,
      images: [additionalImage1Name, additionalImage2Name],
      bedrooms: 3,
      bathrooms: 2,
      kitchens: 1,
      parkingSpaces: 1,
      size: 200,
      petsAllowed: false,
      furnished: true,
      aircon: true,
      minimumAge: 21,
      location: locationId,
      address: '',
      price: 4000,
      hidden: true,
      cancellation: 0,
      available: false,
      rentalTerm: movininTypes.RentalTerm.Monthly,
    })
    await property.save()
    property = new Property({
      name: 'Beautiful House in Detroit',
      agency: agencyId,
      type: movininTypes.PropertyType.House,
      description: '<p>Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium rem aperiam, veritatis et quasi.</p>',
      image: null,
      images: null,
      bedrooms: 3,
      bathrooms: 2,
      kitchens: 1,
      parkingSpaces: 1,
      size: 200,
      petsAllowed: false,
      furnished: true,
      aircon: true,
      minimumAge: 21,
      location: locationId,
      address: '',
      price: 4000,
      hidden: true,
      cancellation: 0,
      available: false,
      rentalTerm: movininTypes.RentalTerm.Monthly,
    })
    await property.save()
    property = new Property({
      name: 'Beautiful House in Detroit',
      agency: agencyId,
      type: movininTypes.PropertyType.House,
      description: '<p>Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium rem aperiam, veritatis et quasi.</p>',
      image: `${nanoid()}.jpg`,
      images: [`${nanoid()}.jpg`],
      bedrooms: 3,
      bathrooms: 2,
      kitchens: 1,
      parkingSpaces: 1,
      size: 200,
      petsAllowed: false,
      furnished: true,
      aircon: true,
      minimumAge: 21,
      location: locationId,
      address: '',
      price: 4000,
      hidden: true,
      cancellation: 0,
      available: false,
      rentalTerm: movininTypes.RentalTerm.Monthly,
    })
    await property.save()
    const booking = new Booking({
      agency: agencyId,
      property: property._id,
      renter: USER1_ID,
      location: locationId,
      from: new Date(2024, 2, 1),
      to: new Date(1990, 2, 4),
      status: movininTypes.BookingStatus.Pending,
      cancellation: true,
      price: 4000,
    })
    await booking.save()
    payload = [agencyId]
    res = await request(app)
      .post('/api/delete-users')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    const b = await Booking.findById(booking._id)
    expect(b).toBeNull()
    const c = await Property.findById(property._id)
    expect(c).toBeNull()
    const s = await User.findById(agencyId)
    expect(s).toBeNull()
    expect(await helper.pathExists(mainImage)).toBeFalsy()
    expect(await helper.pathExists(additionalImage1)).toBeFalsy()
    expect(await helper.pathExists(additionalImage2)).toBeFalsy()
    testHelper.deleteLocation(locationId)

    res = await request(app)
      .post('/api/delete-users')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/verify-recaptcha/:token/:ip', () => {
  it('should verify reCAPTCHA', async () => {
    const ip = '127.0.0.1'
    const recaptchaToken = 'xxxxxxxxxxxxx'
    const previousRecaptchaSecret = process.env.MI_RECAPTCHA_SECRET
    process.env.MI_RECAPTCHA_SECRET = 'test-secret'

    // test success (valid)
    jest.unstable_mockModule('axios', () => ({
      default: {
        post: jest.fn(() => Promise.resolve({ data: { success: true, action: 'submit', score: 0.9 } })),
      },
    }))
    jest.resetModules()

    await jest.isolateModulesAsync(async () => {
      const newApp = (await import('../src/app.js')).default

      const res = await request(newApp)
        .post(`/api/verify-recaptcha/${recaptchaToken}/${ip}`)
      expect(res.statusCode).toBe(200)
    })

    // test failure (not valid)
    jest.unstable_mockModule('axios', () => ({
      default: {
        post: jest.fn(() => Promise.resolve({ data: { success: false } })),
      },
    }))
    jest.resetModules()

    await jest.isolateModulesAsync(async () => {
      const newApp = (await import('../src/app.js')).default

      const res = await request(newApp)
        .post(`/api/verify-recaptcha/${recaptchaToken}/${ip}`)
      expect(res.statusCode).toBe(204)
    })

    // test failure (error)
    jest.unstable_mockModule('axios', () => ({
      default: {
        post: jest.fn(() => Promise.reject(new Error('mock error'))),
      },
    }))
    jest.resetModules()

    await jest.isolateModulesAsync(async () => {
      const newApp = (await import('../src/app.js')).default

      const res = await request(newApp)
        .post(`/api/verify-recaptcha/${recaptchaToken}/${ip}`)
      expect(res.statusCode).toBe(503)
    })

    if (previousRecaptchaSecret === undefined) {
      delete process.env.MI_RECAPTCHA_SECRET
    } else {
      process.env.MI_RECAPTCHA_SECRET = previousRecaptchaSecret
    }
  })
})

describe('POST /api/send-email', () => {
  it('rejects requests without an allowed Origin', async () => {
    let res = await request(app)
      .post('/api/send-email')
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .post('/api/send-email')
      .set('Origin', 'https://unknown.com')
    expect(res.statusCode).toBe(500)
  })
})

describe('Push token and email notification authorization security', () => {
  const agencyEmail = testHelper.GetRandomEmail()
  const managedCustomerEmail = testHelper.GetRandomEmail()
  const victimCustomerEmail = testHelper.GetRandomEmail()
  const attackerCustomerEmail = testHelper.GetRandomEmail()
  let agencyId: string
  let managedCustomerId: string
  let victimCustomerId: string
  let attackerCustomerId: string

  beforeAll(async () => {
    agencyId = await testHelper.createAgency(agencyEmail, 'Push Auth Agency')

    const managedCustomer = new User({
      email: managedCustomerEmail,
      fullName: 'Managed Customer',
      language: testHelper.LANGUAGE,
      type: movininTypes.UserType.User,
      agency: agencyId,
      verified: true,
      active: true,
    })
    await managedCustomer.save()
    managedCustomerId = managedCustomer._id.toString()

    const victimCustomer = new User({
      email: victimCustomerEmail,
      fullName: 'Victim Customer',
      language: testHelper.LANGUAGE,
      type: movininTypes.UserType.User,
      enableEmailNotifications: true,
      verified: true,
      active: true,
    })
    await victimCustomer.save()
    victimCustomerId = victimCustomer._id.toString()

    const attackerCustomer = new User({
      email: attackerCustomerEmail,
      fullName: 'Attacker Customer',
      language: testHelper.LANGUAGE,
      type: movininTypes.UserType.User,
      verified: true,
      active: true,
    })
    await attackerCustomer.save()
    attackerCustomerId = attackerCustomer._id.toString()
  })

  afterAll(async () => {
    await PushToken.deleteMany({ user: { $in: [managedCustomerId, victimCustomerId, attackerCustomerId] } })
    await User.deleteMany({ _id: { $in: [managedCustomerId, victimCustomerId, attackerCustomerId] } })
    await testHelper.deleteAgency(agencyId)
  })

  it('prevents cross-user and agency access to push token endpoints', async () => {
    const victimToken = await testHelper.generateToken(victimCustomerId)
    const attackerToken = await testHelper.generateToken(attackerCustomerId)
    const agencyToken = await testHelper.generateToken(agencyId)
    const victimPushToken = `ExponentPushToken[${nanoid()}]`

    // Victim registers own push token
    let res = await request(app)
      .post(`/api/create-push-token/${victimCustomerId}/${victimPushToken}`)
      .set(env.X_ACCESS_TOKEN, victimToken)
    expect(res.statusCode).toBe(200)

    // Attacker customer and unrelated agency cannot read, replace, or delete victim's push token
    for (const callerToken of [attackerToken, agencyToken]) {
      res = await request(app)
        .get(`/api/push-token/${victimCustomerId}`)
        .set(env.X_ACCESS_TOKEN, callerToken)
      expect(res.statusCode).toBe(403)

      res = await request(app)
        .post(`/api/delete-push-token/${victimCustomerId}`)
        .set(env.X_ACCESS_TOKEN, callerToken)
      expect(res.statusCode).toBe(403)

      res = await request(app)
        .post(`/api/create-push-token/${victimCustomerId}/ExponentPushToken[attacker]`)
        .set(env.X_ACCESS_TOKEN, callerToken)
      expect(res.statusCode).toBe(403)
    }

    // Victim's token remains intact
    res = await request(app)
      .get(`/api/push-token/${victimCustomerId}`)
      .set(env.X_ACCESS_TOKEN, victimToken)
    expect(res.statusCode).toBe(200)
    expect(res.body).toBe(victimPushToken)

    // Victim can delete own push token
    res = await request(app)
      .post(`/api/delete-push-token/${victimCustomerId}`)
      .set(env.X_ACCESS_TOKEN, victimToken)
    expect(res.statusCode).toBe(200)
    expect(await PushToken.findOne({ user: victimCustomerId })).toBeNull()
  })

  it('prevents users and agencys from changing another user email notifications setting', async () => {
    const victimToken = await testHelper.generateToken(victimCustomerId)
    const attackerToken = await testHelper.generateToken(attackerCustomerId)
    const agencyToken = await testHelper.generateToken(agencyId)

    for (const callerToken of [attackerToken, agencyToken]) {
      const res = await request(app)
        .post('/api/update-email-notifications')
        .set(env.X_ACCESS_TOKEN, callerToken)
        .send({ _id: victimCustomerId, enableEmailNotifications: false })
      expect(res.statusCode).toBe(403)
      expect((await User.findById(victimCustomerId))?.enableEmailNotifications).toBe(true)
    }

    // Victim can update own setting
    const res = await request(app)
      .post('/api/update-email-notifications')
      .set(env.X_ACCESS_TOKEN, victimToken)
      .send({ _id: victimCustomerId, enableEmailNotifications: false })
    expect(res.statusCode).toBe(200)
    expect((await User.findById(victimCustomerId))?.enableEmailNotifications).toBe(false)
  })
})

describe('Path traversal protection on avatar', () => {
  const createdEmails: string[] = []
  const createdFiles: string[] = []

  afterEach(async () => {
    await User.deleteMany({ email: { $in: createdEmails } })
    createdEmails.length = 0

    for (const file of createdFiles) {
      if (await helper.pathExists(file)) {
        await asyncFs.unlink(file)
      }
    }
    createdFiles.length = 0
  })

  it('rejects traversal avatar on sign-up without creating the account', async () => {
    const targetName = `target-${nanoid()}.jpg`
    const targetPath = path.join(env.CDN_PROPERTIES, targetName)
    await asyncFs.copyFile(AVATAR1_PATH, targetPath)
    createdFiles.push(targetPath)

    const email = testHelper.GetRandomEmail()
    createdEmails.push(email)

    const res = await request(app)
      .post('/api/sign-up')
      .send({
        email,
        password: testHelper.PASSWORD,
        fullName: 'Traversal Signup User',
        language: testHelper.LANGUAGE,
        avatar: `../properties/${targetName}`,
      })

    expect(res.statusCode).toBe(400)
    expect(await User.findOne({ email })).toBeNull()
    expect(await helper.pathExists(targetPath)).toBe(true)
  })

  it('rejects traversal avatar on admin create-user without creating the account', async () => {
    const targetName = `target-${nanoid()}.jpg`
    const targetPath = path.join(env.CDN_PROPERTIES, targetName)
    await asyncFs.copyFile(AVATAR1_PATH, targetPath)
    createdFiles.push(targetPath)

    const email = testHelper.GetRandomEmail()
    createdEmails.push(email)
    const adminToken = await testHelper.signinAsAdmin()

    try {
      const res = await request(app)
        .post('/api/create-user')
        .set(env.X_ACCESS_TOKEN, adminToken)
        .send({
          email,
          fullName: 'Traversal Create User',
          language: testHelper.LANGUAGE,
          phone: '',
          location: '',
          bio: '',
          password: testHelper.PASSWORD,
          avatar: `../properties/${targetName}`,
        })

      expect(res.statusCode).toBe(400)
      expect(await User.findOne({ email })).toBeNull()
      expect(await helper.pathExists(targetPath)).toBe(true)
    } finally {
      await testHelper.signout(adminToken)
    }
  })

  it('never unlinks files outside CDN_USERS on delete-avatar, update-avatar, or delete-users', async () => {
    const targetName = `target-${nanoid()}.jpg`
    const targetPath = path.join(env.CDN_PROPERTIES, targetName)
    await asyncFs.copyFile(AVATAR1_PATH, targetPath)
    createdFiles.push(targetPath)

    const email = testHelper.GetRandomEmail()
    createdEmails.push(email)
    const user = new User({
      email,
      fullName: 'Seeded Traversal User',
      language: testHelper.LANGUAGE,
      type: movininTypes.UserType.User,
      avatar: `../properties/${targetName}`,
      verified: true,
      active: true,
    })
    await user.save()

    const userToken = await testHelper.generateToken(user._id.toString())
    const adminToken = await testHelper.signinAsAdmin()

    try {
      // delete-avatar must not unlink targetPath
      let res = await request(app)
        .post(`/api/delete-avatar/${user._id.toString()}`)
        .set(env.X_ACCESS_TOKEN, userToken)
      expect(res.statusCode).toBe(200)
      expect(await helper.pathExists(targetPath)).toBe(true)

      // Re-seed traversal avatar and verify update-avatar
      user.avatar = `../properties/${targetName}`
      await user.save()

      res = await request(app)
        .post(`/api/update-avatar/${user._id.toString()}`)
        .set(env.X_ACCESS_TOKEN, userToken)
        .attach('image', AVATAR2_PATH)
      expect(res.statusCode).toBe(200)
      expect(await helper.pathExists(targetPath)).toBe(true)
      createdFiles.push(path.join(env.CDN_USERS, res.body as string))

      // Re-seed traversal avatar and verify delete-users
      user.avatar = `../properties/${targetName}`
      await user.save()

      res = await request(app)
        .post('/api/delete-users')
        .set(env.X_ACCESS_TOKEN, adminToken)
        .send([user._id.toString()])
      expect(res.statusCode).toBe(200)
      expect(await User.findById(user._id)).toBeNull()
      expect(await helper.pathExists(targetPath)).toBe(true)
    } finally {
      await testHelper.signout(adminToken)
    }
  })
})
