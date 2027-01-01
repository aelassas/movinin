import 'dotenv/config'
import { jest } from '@jest/globals'
import request from 'supertest'
import mongoose from 'mongoose'
import url from 'url'
import path from 'path'
import asyncFs from 'node:fs/promises'
import { nanoid } from 'nanoid'
import * as movininTypes from ':movinin-types'
import * as databaseHelper from '../src/utils/databaseHelper'
import app from '../src/app'
import * as env from '../src/config/env.config'
import * as testHelper from './testHelper'
import * as helper from '../src/utils/helper'
import Property from '../src/models/Property'
import Booking from '../src/models/Booking'

const __filename = url.fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const MAIN_IMAGE1 = 'main1.jpg'
const MAIN_IMAGE1_PATH = path.resolve(__dirname, `./img/${MAIN_IMAGE1}`)
const ADDITIONAL_IMAGE1_1 = 'additional1-1.jpg'
const ADDITIONAL_IMAGE1_1_PATH = path.resolve(__dirname, `./img/${ADDITIONAL_IMAGE1_1}`)
const ADDITIONAL_IMAGE1_2 = 'additional1-2.jpg'
const ADDITIONAL_IMAGE1_2_PATH = path.resolve(__dirname, `./img/${ADDITIONAL_IMAGE1_2}`)
const MAIN_IMAGE2 = 'main2.jpg'
const MAIN_IMAGE2_PATH = path.resolve(__dirname, `./img/${MAIN_IMAGE2}`)
const ADDITIONAL_IMAGE2_1 = 'additional2-1.jpg'
const ADDITIONAL_IMAGE2_1_PATH = path.resolve(__dirname, `./img/${ADDITIONAL_IMAGE2_1}`)
const ADDITIONAL_IMAGE2_2 = 'additional2-2.jpg'
const ADDITIONAL_IMAGE2_2_PATH = path.resolve(__dirname, `./img/${ADDITIONAL_IMAGE2_2}`)

let AGENCY1_ID: string
let AGENCY2_ID: string
let LOCATION1_ID: string
let LOCATION2_ID: string
let PROPERTY_ID: string

//
// Connecting and initializing the database before running the test suite
//
beforeAll(async () => {
  testHelper.initializeLogger()

  await databaseHelper.connect(env.DB_URI, false, false)
  await testHelper.initialize()

  // create two agencies
  const agencyName1 = testHelper.getAgencyName()
  AGENCY1_ID = await testHelper.createAgency(`${agencyName1}@test.movinin.io`, agencyName1)
  const agencyName2 = testHelper.getAgencyName()
  AGENCY2_ID = await testHelper.createAgency(`${agencyName2}@test.movinin.io`, agencyName2)

  // create two locations
  LOCATION1_ID = await testHelper.createLocation('Location 1 EN', 'Location 1 FR')
  LOCATION2_ID = await testHelper.createLocation('Location 2 EN', 'Location 2 FR')
})

//
// Closing and cleaning the database connection after running the test suite
//
afterAll(async () => {
  await testHelper.close()

  // delete agencies
  await testHelper.deleteAgency(AGENCY1_ID)
  await testHelper.deleteAgency(AGENCY2_ID)

  // delete locations
  await testHelper.deleteLocation(LOCATION1_ID)
  await testHelper.deleteLocation(LOCATION2_ID)

  await databaseHelper.close()
})

afterEach(() => {
  jest.clearAllMocks()
  jest.resetModules()
})

//
// Unit tests
//

describe('POST /api/create-property', () => {
  it('should create a property', async () => {
    const token = await testHelper.signinAsAdmin()

    const mainImage = path.join(env.CDN_TEMP_PROPERTIES, MAIN_IMAGE1)
    if (!(await helper.pathExists(mainImage))) {
      await asyncFs.copyFile(MAIN_IMAGE1_PATH, mainImage)
    }
    const additionalImage1 = path.join(env.CDN_TEMP_PROPERTIES, ADDITIONAL_IMAGE1_1)
    if (!(await helper.pathExists(additionalImage1))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE1_1_PATH, additionalImage1)
    }
    const additionalImage2 = path.join(env.CDN_TEMP_PROPERTIES, ADDITIONAL_IMAGE1_2)
    if (!(await helper.pathExists(additionalImage2))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE1_2_PATH, additionalImage2)
    }
    const payload: movininTypes.CreatePropertyPayload = {
      name: 'Beautiful House in Detroit',
      agency: AGENCY1_ID,
      type: movininTypes.PropertyType.House,
      description: '<p>Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium rem aperiam, veritatis et quasi.</p>',
      image: MAIN_IMAGE1,
      images: [ADDITIONAL_IMAGE1_1, ADDITIONAL_IMAGE1_2],
      bedrooms: 3,
      bathrooms: 2,
      kitchens: 1,
      parkingSpaces: 1,
      size: 200,
      petsAllowed: false,
      furnished: true,
      aircon: true,
      minimumAge: 21,
      location: LOCATION1_ID,
      address: '',
      price: 4000,
      hidden: true,
      cancellation: 0,
      available: false,
      rentalTerm: movininTypes.RentalTerm.Monthly,
    }
    let res = await request(app)
      .post('/api/create-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    const property = res.body
    expect(property.blockOnPay).toBe(true)
    PROPERTY_ID = property._id

    if (!(await helper.pathExists(mainImage))) {
      await asyncFs.copyFile(MAIN_IMAGE1_PATH, mainImage)
    }
    payload.images = undefined
    res = await request(app)
      .post('/api/create-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    const deleteRes = await Property.deleteOne({ _id: res.body._id })
    expect(deleteRes.deletedCount).toBe(1)

    if (!(await helper.pathExists(mainImage))) {
      await asyncFs.copyFile(MAIN_IMAGE1_PATH, mainImage)
    }
    payload.images = ['unknown.jpg']
    res = await request(app)
      .post('/api/create-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .post('/api/create-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    payload.image = 'unknown.jpg'
    res = await request(app)
      .post('/api/create-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    payload.image = MAIN_IMAGE1
    payload.images = [payload.image]
    res = await request(app)
      .post('/api/create-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .post('/api/create-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send({ image: 'image.jpg' })
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })

  it('should enforce authenticated agency ownership when an agency creates a property', async () => {
    const agency1Token = await testHelper.generateToken(AGENCY1_ID)
    const mainImage = path.join(env.CDN_TEMP_PROPERTIES, MAIN_IMAGE1)
    if (!(await helper.pathExists(mainImage))) {
      await asyncFs.copyFile(MAIN_IMAGE1_PATH, mainImage)
    }

    const payload: movininTypes.CreatePropertyPayload = {
      name: 'Injected Property',
      agency: AGENCY2_ID, // Agency 1 attempts to assign property to Agency 2
      type: movininTypes.PropertyType.House,
      description: '<p>Test description</p>',
      image: MAIN_IMAGE1,
      images: [],
      bedrooms: 2,
      bathrooms: 1,
      kitchens: 1,
      parkingSpaces: 1,
      size: 120,
      petsAllowed: false,
      furnished: true,
      aircon: true,
      minimumAge: 21,
      location: LOCATION1_ID,
      address: '',
      price: 1500,
      hidden: false,
      cancellation: 0,
      available: true,
      rentalTerm: movininTypes.RentalTerm.Monthly,
    }

    const res = await request(app)
      .post('/api/create-property')
      .set(env.X_ACCESS_TOKEN, agency1Token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body.agency).toBe(AGENCY1_ID)

    const createdProperty = await Property.findById(res.body._id)
    expect(createdProperty?.agency.toString()).toBe(AGENCY1_ID)
    if (createdProperty?.image) {
      const imgPath = path.join(env.CDN_PROPERTIES, createdProperty.image)
      if (await helper.pathExists(imgPath)) {
        await asyncFs.unlink(imgPath)
      }
    }
    await createdProperty?.deleteOne()
  })

  it('should reject traversal filenames and disallowed extensions', async () => {
    const token = await testHelper.signinAsAdmin()

    const basePayload: movininTypes.CreatePropertyPayload = {
      name: 'Unsafe Property',
      agency: AGENCY1_ID,
      type: movininTypes.PropertyType.House,
      description: '<p>Test description</p>',
      image: '../secret.jpg',
      images: [],
      bedrooms: 2,
      bathrooms: 1,
      kitchens: 1,
      parkingSpaces: 1,
      size: 120,
      petsAllowed: false,
      furnished: true,
      aircon: true,
      minimumAge: 21,
      location: LOCATION1_ID,
      address: '',
      price: 1500,
      hidden: false,
      cancellation: 0,
      available: true,
      rentalTerm: movininTypes.RentalTerm.Monthly,
    }

    let res = await request(app)
      .post('/api/create-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(basePayload)
    expect(res.statusCode).toBe(400)

    const badExtName = `${nanoid()}.txt`
    const badExtPath = path.join(env.CDN_TEMP_PROPERTIES, badExtName)
    await asyncFs.writeFile(badExtPath, 'not an image')
    try {
      res = await request(app)
        .post('/api/create-property')
        .set(env.X_ACCESS_TOKEN, token)
        .send({ ...basePayload, image: badExtName })
      expect(res.statusCode).toBe(400)
    } finally {
      if (await helper.pathExists(badExtPath)) {
        await asyncFs.unlink(badExtPath)
      }
    }

    await testHelper.signout(token)
  })
})

describe('PUT /api/update-property', () => {
  it('should update a property', async () => {
    const token = await testHelper.signinAsAdmin()

    const mainImage = path.join(env.CDN_TEMP_PROPERTIES, MAIN_IMAGE2)
    if (!(await helper.pathExists(mainImage))) {
      await asyncFs.copyFile(MAIN_IMAGE2_PATH, mainImage)
    }

    const additionalImage1 = path.join(env.CDN_TEMP_PROPERTIES, ADDITIONAL_IMAGE2_1)
    if (!(await helper.pathExists(additionalImage1))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE2_1_PATH, additionalImage1)
    }

    const additionalImage2 = path.join(env.CDN_TEMP_PROPERTIES, ADDITIONAL_IMAGE2_2)
    if (!(await helper.pathExists(additionalImage2))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE2_2_PATH, additionalImage2)
    }

    const payload: movininTypes.UpdatePropertyPayload = {
      _id: PROPERTY_ID,
      name: 'Beautiful Townhouse in Detroit',
      agency: AGENCY2_ID,
      type: movininTypes.PropertyType.Townhouse,
      description: '<p>Perspiciatis unde omnis iste natus error sit voluptatem accusantium rem aperiam, veritatis et quasi.</p>',
      image: MAIN_IMAGE2,
      images: [ADDITIONAL_IMAGE2_1, ADDITIONAL_IMAGE2_2],
      bedrooms: 2,
      bathrooms: 1,
      kitchens: 2,
      parkingSpaces: 2,
      size: 250,
      petsAllowed: true,
      furnished: false,
      aircon: false,
      minimumAge: 23,
      location: LOCATION2_ID,
      address: 'Detroit',
      price: 1000,
      hidden: false,
      cancellation: 50,
      available: true,
      rentalTerm: movininTypes.RentalTerm.Weekly,
      blockOnPay: false,
    }
    let res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    let property = res.body
    expect(property.name).toBe('Beautiful Townhouse in Detroit')
    expect(property.agency).toBe(AGENCY2_ID)
    expect(property.type).toBe(movininTypes.PropertyType.Townhouse)
    expect(property.description).toBe('<p>Perspiciatis unde omnis iste natus error sit voluptatem accusantium rem aperiam, veritatis et quasi.</p>')
    expect(property.image).toBeDefined()
    expect(property.images.length).toBe(2)
    expect(property.bedrooms).toBe(2)
    expect(property.bathrooms).toBe(1)
    expect(property.kitchens).toBe(2)
    expect(property.parkingSpaces).toBe(2)
    expect(property.size).toBe(250)
    expect(property.petsAllowed).toBeTruthy()
    expect(property.furnished).toBeFalsy()
    expect(property.aircon).toBeFalsy()
    expect(property.minimumAge).toBe(23)
    expect(property.location).toBe(LOCATION2_ID)
    expect(property.address).toBe('Detroit')
    expect(property.price).toBe(1000)
    expect(property.hidden).toBeFalsy()
    expect(property.cancellation).toBe(50)
    expect(property.available).toBeTruthy()
    expect(property.rentalTerm).toBe(movininTypes.RentalTerm.Weekly)
    expect(property.blockOnPay).toBe(false)

    payload.image = ''
    payload.images = undefined
    res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    property = res.body
    expect(property.image).toBeDefined()
    expect(property.images.length).toBe(0)

    if (!(await helper.pathExists(mainImage))) {
      await asyncFs.copyFile(MAIN_IMAGE2_PATH, mainImage)
    }
    if (!(await helper.pathExists(additionalImage1))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE2_1_PATH, additionalImage1)
    }
    if (!(await helper.pathExists(additionalImage2))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE2_2_PATH, additionalImage2)
    }
    payload.images = [ADDITIONAL_IMAGE2_1, ADDITIONAL_IMAGE2_2]
    res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    if (!(await helper.pathExists(mainImage))) {
      await asyncFs.copyFile(MAIN_IMAGE2_PATH, mainImage)
    }
    payload.images = []
    res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    if (await helper.pathExists(additionalImage1)) {
      asyncFs.unlink(additionalImage1)
    }
    if (!(await helper.pathExists(additionalImage1))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE2_1_PATH, additionalImage1)
    }
    if (!(await helper.pathExists(additionalImage2))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE2_2_PATH, additionalImage2)
    }
    property = await Property.findById(PROPERTY_ID)
    property.images = [ADDITIONAL_IMAGE2_1, ADDITIONAL_IMAGE2_2, `${nanoid()}.jpg`]
    property.image = `${nanoid()}.jpg`
    await property.save()
    payload.images = [ADDITIONAL_IMAGE2_1, `${nanoid()}.jpg`]
    res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    property = await Property.findById(PROPERTY_ID)
    property.images = [`${nanoid()}.jpg`]
    await property.save()
    payload.images = []
    res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    property = await Property.findById(PROPERTY_ID)
    property.images = []
    await property.save()
    if (!(await helper.pathExists(mainImage))) {
      await asyncFs.copyFile(MAIN_IMAGE2_PATH, mainImage)
    }
    if (!(await helper.pathExists(additionalImage1))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE2_1_PATH, additionalImage1)
    }
    if (!(await helper.pathExists(additionalImage2))) {
      await asyncFs.copyFile(ADDITIONAL_IMAGE2_2_PATH, additionalImage2)
    }
    payload._id = PROPERTY_ID
    payload.image = MAIN_IMAGE2
    payload.images = [ADDITIONAL_IMAGE2_1, ADDITIONAL_IMAGE2_2]
    res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)

    payload._id = testHelper.GetRandromObjectIdAsString()
    res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(204)

    payload._id = '0'
    res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .put('/api/update-property')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(500)

    await testHelper.signout(token)
  })

  it("should prevent an agency from transferring a property to another agency or updating another agency's property", async () => {
    const agency1Token = await testHelper.generateToken(AGENCY1_ID)
    const agency2Token = await testHelper.generateToken(AGENCY2_ID)

    const property = new Property({
      name: 'Transfer Guard Property',
      agency: AGENCY1_ID,
      type: movininTypes.PropertyType.House,
      description: '<p>Test description</p>',
      image: 'guard.jpg',
      images: [],
      bedrooms: 2,
      bathrooms: 1,
      kitchens: 1,
      parkingSpaces: 1,
      size: 120,
      petsAllowed: false,
      furnished: true,
      aircon: true,
      minimumAge: 21,
      location: LOCATION1_ID,
      address: '',
      price: 1500,
      hidden: false,
      cancellation: 0,
      available: true,
      rentalTerm: movininTypes.RentalTerm.Monthly,
    })
    await property.save()

    try {
      const payload: movininTypes.UpdatePropertyPayload = {
        _id: property._id.toString(),
        name: 'Transfer Guard Property Updated',
        agency: AGENCY2_ID, // Agency 1 attempts to transfer ownership to Agency 2
        type: movininTypes.PropertyType.House,
        description: '<p>Test description</p>',
        image: '',
        images: [],
        bedrooms: 2,
        bathrooms: 1,
        kitchens: 1,
        parkingSpaces: 1,
        size: 120,
        petsAllowed: false,
        furnished: true,
        aircon: true,
        minimumAge: 21,
        location: LOCATION1_ID,
        address: '',
        price: 1600,
        hidden: false,
        cancellation: 0,
        available: true,
        rentalTerm: movininTypes.RentalTerm.Monthly,
        blockOnPay: true,
      }

      // Agency 2 cannot update Agency 1's property
      let res = await request(app)
        .put('/api/update-property')
        .set(env.X_ACCESS_TOKEN, agency2Token)
        .send(payload)
      expect(res.statusCode).toBe(403)

      // Agency 1 updates own property, but agency field remains locked to AGENCY1_ID
      res = await request(app)
        .put('/api/update-property')
        .set(env.X_ACCESS_TOKEN, agency1Token)
        .send(payload)
      expect(res.statusCode).toBe(200)
      expect(res.body.agency).toBe(AGENCY1_ID)
      expect((await Property.findById(property._id))?.agency.toString()).toBe(AGENCY1_ID)
    } finally {
      await property.deleteOne()
    }
  })
})

describe('POST /api/delete-property-image/:id/:image', () => {
  it('should delete an additional property image', async () => {
    const token = await testHelper.signinAsAdmin()

    let property = await Property.findById(PROPERTY_ID)
    expect(property?.images).toBeDefined()
    expect(property?.images?.length).toBe(2)
    const otherAgencyId = property?.agency?.toString() === AGENCY1_ID ? AGENCY2_ID : AGENCY1_ID
    const otherAgencyToken = await testHelper.generateToken(otherAgencyId)
    const additionalImageName = (property?.images ?? [])[0]
    const additionalImagePath = path.join(env.CDN_PROPERTIES, additionalImageName)
    let imageExists = await helper.pathExists(additionalImagePath)
    expect(imageExists).toBeTruthy()

    // test failure (another agency cannot delete the property's image)
    let res = await request(app)
      .post(`/api/delete-property-image/${PROPERTY_ID}/${additionalImageName}`)
      .set(env.X_ACCESS_TOKEN, otherAgencyToken)
    expect(res.statusCode).toBe(403)
    imageExists = await helper.pathExists(additionalImagePath)
    expect(imageExists).toBeTruthy()
    expect((await Property.findById(PROPERTY_ID))?.images).toContain(additionalImageName)

    // test success (admin deletes additional image)
    res = await request(app)
      .post(`/api/delete-property-image/${PROPERTY_ID}/${additionalImageName}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)
    property = await Property.findById(PROPERTY_ID)
    expect(property?.images?.length).toBe(1)
    imageExists = await helper.pathExists(additionalImagePath)
    expect(imageExists).toBeFalsy()

    const image = `${nanoid()}.jpg`
    property!.images?.push(image)
    await property?.save()
    res = await request(app)
      .post(`/api/delete-property-image/${PROPERTY_ID}/${image}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    res = await request(app)
      .post(`/api/delete-property-image/${testHelper.GetRandromObjectIdAsString()}/${additionalImageName}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .post(`/api/delete-property-image/${PROPERTY_ID}/unknown.jpg`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .post(`/api/delete-property-image/0/${additionalImageName}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/upload-property-image', () => {
  it('should upload a property image', async () => {
    const token = await testHelper.signinAsAdmin()

    let res = await request(app)
      .post('/api/upload-property-image')
      .set(env.X_ACCESS_TOKEN, token)
      .attach('image', MAIN_IMAGE1_PATH)
    expect(res.statusCode).toBe(200)
    const filename = res.body as string
    const filePath = path.resolve(env.CDN_TEMP_PROPERTIES, filename)
    const imageExists = await helper.pathExists(filePath)
    expect(imageExists).toBeTruthy()
    await asyncFs.unlink(filePath)

    res = await request(app)
      .post('/api/upload-property-image')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })

  it('should reject disallowed file extensions', async () => {
    const token = await testHelper.signinAsAdmin()

    const res = await request(app)
      .post('/api/upload-property-image')
      .set(env.X_ACCESS_TOKEN, token)
      .attach('image', Buffer.from('not an image'), 'malicious.txt')
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/delete-temp-property-image/:image', () => {
  it('should delete a temporary property image', async () => {
    const token = await testHelper.signinAsAdmin()

    const tempImage = path.join(env.CDN_TEMP_PROPERTIES, MAIN_IMAGE1)
    if (!(await helper.pathExists(tempImage))) {
      await asyncFs.copyFile(MAIN_IMAGE1_PATH, tempImage)
    }
    let res = await request(app)
      .post(`/api/delete-temp-property-image/${MAIN_IMAGE1}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)
    const tempImageExists = await helper.pathExists(tempImage)
    expect(tempImageExists).toBeFalsy()

    // res = await request(app)
    //   .post('/api/delete-temp-property-image/unknown.jpg')
    //   .set(env.X_ACCESS_TOKEN, token)
    // expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })

  it('should block path traversal and drive-letter prefixes', async () => {
    const token = await testHelper.signinAsAdmin()

    let res = await request(app)
      .post('/api/delete-temp-property-image/..%2Fsecret.jpg')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(403)

    res = await request(app)
      .post('/api/delete-temp-property-image/C:secret.jpg')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(403)

    await testHelper.signout(token)
  })
})

describe('GET /api/property/:id/:language', () => {
  it('should return a property', async () => {
    let res = await request(app)
      .get(`/api/property/${PROPERTY_ID}/${testHelper.LANGUAGE}`)
    expect(res.statusCode).toBe(200)
    expect(res.body.name).toBe('Beautiful Townhouse in Detroit')

    res = await request(app)
      .get(`/api/property/${testHelper.GetRandromObjectIdAsString()}/${testHelper.LANGUAGE}`)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .get(`/api/property/0/${testHelper.LANGUAGE}`)
    expect(res.statusCode).toBe(400)
  })
})

describe('POST /api/properties/:page/:size', () => {
  it('should return properties', async () => {
    const token = await testHelper.signinAsAdmin()

    const payload: movininTypes.GetPropertiesPayload = {
      agencies: [AGENCY2_ID],
      types: [movininTypes.PropertyType.Townhouse],
      rentalTerms: [movininTypes.RentalTerm.Weekly],
      availability: [movininTypes.Availablity.Available, movininTypes.Availablity.Unavailable],
      language: testHelper.LANGUAGE,
    }

    let res = await request(app)
      .post(`/api/properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body[0].resultData.length).toBeGreaterThan(0)

    res = await request(app)
      .post(`/api/properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    payload.availability = [movininTypes.Availablity.Available]
    res = await request(app)
      .post(`/api/properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body[0].resultData.length).toBeGreaterThan(0)

    payload.availability = [movininTypes.Availablity.Unavailable]
    res = await request(app)
      .post(`/api/properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body[0].resultData.length).toBe(0)

    payload.availability = []
    res = await request(app)
      .post(`/api/properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body[0].resultData.length).toBe(0)

    payload.types = undefined
    payload.rentalTerms = undefined
    payload.availability = undefined
    payload.language = undefined
    res = await request(app)
      .post(`/api/properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body[0].resultData.length).toBe(0)

    await testHelper.signout(token)
  })
})

describe('POST /api/booking-properties/:page/:size', () => {
  it('should return booking properties', async () => {
    const token = await testHelper.signinAsAdmin()

    const payload: movininTypes.GetBookingPropertiesPayload = {
      agency: AGENCY2_ID,
      location: LOCATION2_ID,
    }
    let res = await request(app)
      .post(`/api/booking-properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body.length).toBeGreaterThan(0)

    res = await request(app)
      .post(`/api/booking-properties/unknown/${testHelper.SIZE}`)
      .set(env.X_ACCESS_TOKEN, token)
      .send(payload)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('POST /api/frontend-properties/:page/:size', () => {
  it('should return frontend properties', async () => {
    const payload: movininTypes.GetPropertiesPayload = {
      agencies: [AGENCY2_ID],
      types: [movininTypes.PropertyType.Townhouse],
      rentalTerms: [movininTypes.RentalTerm.Weekly],
      location: LOCATION2_ID,
      from: new Date(2024, 0, 1),
      to: new Date(2024, 1, 1),
    }
    let res = await request(app)
      .post(`/api/frontend-properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body[0].resultData.length).toBeGreaterThan(0)

    payload.types = undefined
    payload.rentalTerms = undefined
    res = await request(app)
      .post(`/api/frontend-properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body[0].resultData.length).toBe(0)

    // test failure (from missing)
    payload.from = undefined
    res = await request(app)
      .post(`/api/frontend-properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .send(payload)
    expect(res.statusCode).toBe(400)
    payload.from = new Date(2024, 0, 1)

    // test failure (to missing)
    payload.to = undefined
    res = await request(app)
      .post(`/api/frontend-properties/${testHelper.PAGE}/${testHelper.SIZE}`)
      .send(payload)
    expect(res.statusCode).toBe(400)
    payload.to = new Date(2024, 1, 1)

    res = await request(app)
      .post(`/api/frontend-properties/${testHelper.PAGE}/${testHelper.SIZE}`)
    expect(res.statusCode).toBe(400)

    const env = await import('../src/config/env.config.js')
    jest.unstable_mockModule('../src/config/env.config.js', () => ({
      ADMIN_HOST: 'http://localhost:3003',
      FRONTEND_HOST: 'http://localhost:3004',
      STRIPE_SECRET_KEY: 'xxxxxxxxxxxx',
      DB_SERVER_SIDE_JAVASCRIPT: true,
      DEFAULT_LANGUAGE: 'en',
      CDN_ROOT: env.CDN_ROOT,
      CDN_USERS: env.CDN_USERS,
      CDN_TEMP_USERS: env.CDN_TEMP_USERS,
      CDN_LOCATIONS: env.CDN_LOCATIONS,
      CDN_TEMP_LOCATIONS: env.CDN_TEMP_LOCATIONS,
      CDN_PROPERTIES: env.CDN_PROPERTIES,
      CDN_TEMP_PROPERTIES: env.CDN_TEMP_PROPERTIES,
    }))

    jest.unstable_mockModule('../src/models/Location.js', () => ({
      default: {
        find: jest.fn(() => ({
          select: () => ({
            lean: () => Promise.resolve([
              { _id: new mongoose.Types.ObjectId('64a6f7a739a67a2f1c3c1234') },
              { _id: new mongoose.Types.ObjectId('64a6f7a739a67a2f1c3c5678') },
            ]),
          }),
        })),
      },
    }))

    jest.unstable_mockModule('../src/models/Property.js', () => ({
      default: {
        aggregate: jest.fn(() => Promise.resolve([
          {
            resultData: [
              {
                _id: new mongoose.Types.ObjectId(),
                name: 'Mocked Property',
                rentalTerm: 'Weekly',
                dailyPrice: 100,
                agency: {
                  _id: '64a6f7a739a67a2f1c3b4567',
                  fullName: 'Test Agency',
                  avatar: 'avatar.png',
                },
              },
            ],
            pageInfo: [{ totalRecords: 1 }],
          },
        ])),
      },
    }))

    jest.resetModules()
    await jest.isolateModulesAsync(async () => {
      const newApp = (await import('../src/app.js')).default
      res = await request(newApp)
        .post(`/api/frontend-properties/${testHelper.PAGE}/${testHelper.SIZE}`)
        .send(payload)
      expect(res.statusCode).toBe(200)
      expect(res.body[0].resultData.length).toBe(1)
    })
  })

  it('should treat booking end dates as exclusive checkout boundaries', async () => {
    const property = new Property({
      name: 'Checkout Boundary Test Property',
      agency: AGENCY2_ID,
      type: movininTypes.PropertyType.House,
      description: 'Property for booking availability boundary tests.',
      bedrooms: 1,
      bathrooms: 1,
      petsAllowed: false,
      furnished: true,
      minimumAge: 21,
      location: LOCATION2_ID,
      price: 100,
      rentalTerm: movininTypes.RentalTerm.Daily,
      available: true,
      hidden: false,
      blockOnPay: true,
    })
    await property.save()

    const bookingFrom = new Date('2027-10-28T12:00:00.000Z')
    const bookingTo = new Date('2027-10-30T12:00:00.000Z')
    const adjacentSearchTo = new Date('2027-11-02T12:00:00.000Z')
    const overlappingSearchFrom = new Date('2027-10-29T12:00:00.000Z')
    const search = async (from: Date, to: Date) => {
      const res = await request(app)
        .post(`/api/frontend-properties/${testHelper.PAGE}/${testHelper.SIZE}`)
        .send({
          agencies: [AGENCY2_ID],
          types: [movininTypes.PropertyType.House],
          rentalTerms: [movininTypes.RentalTerm.Daily],
          location: LOCATION2_ID,
          from,
          to,
        })

      expect(res.statusCode).toBe(200)
      return res.body[0].resultData.some(
        (result: { _id: string }) => result._id === property._id.toString(),
      )
    }

    try {
      const booking = new Booking({
        agency: AGENCY2_ID,
        property: property._id,
        renter: testHelper.getUserId(),
        location: LOCATION2_ID,
        from: bookingFrom,
        to: bookingTo,
        status: movininTypes.BookingStatus.Paid,
        price: 200,
      })
      await booking.save()

      expect(await search(bookingTo, adjacentSearchTo)).toBe(true)
      expect(await search(overlappingSearchFrom, adjacentSearchTo)).toBe(false)

      for (const status of [
        movininTypes.BookingStatus.Paid,
        movininTypes.BookingStatus.Reserved,
        movininTypes.BookingStatus.Deposit,
      ]) {
        booking.status = status
        await booking.save()
        expect(await search(overlappingSearchFrom, adjacentSearchTo)).toBe(false)
      }

      property.blockOnPay = false
      await property.save()
      booking.status = movininTypes.BookingStatus.Paid
      await booking.save()
      expect(await search(overlappingSearchFrom, adjacentSearchTo)).toBe(true)

      property.blockOnPay = true
      await property.save()
      await booking.deleteOne()
      expect(await search(bookingTo, adjacentSearchTo)).toBe(true)
    } finally {
      await Booking.deleteMany({ property: property._id })
      await property.deleteOne()
    }
  })
})

describe('GET /api/check-property/:id', () => {
  it('should check a property', async () => {
    const token = await testHelper.signinAsAdmin()

    let res = await request(app)
      .get(`/api/check-property/${PROPERTY_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    const booking = new Booking({
      agency: AGENCY1_ID,
      property: PROPERTY_ID,
      renter: testHelper.getUserId(),
      location: LOCATION1_ID,
      from: new Date(2024, 2, 1),
      to: new Date(1990, 2, 4),
      status: movininTypes.BookingStatus.Pending,
      cancellation: true,
      price: 4000,
    })
    await booking.save()
    res = await request(app)
      .get(`/api/check-property/${PROPERTY_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)
    await Booking.deleteOne({ _id: booking._id })

    res = await request(app)
      .get('/api/check-property/0')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .get('/api/check-property/0')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})

describe('DELETE /api/delete-property/:id', () => {
  it('should delete a property', async () => {
    const token = await testHelper.signinAsAdmin()

    let res = await request(app)
      .delete(`/api/delete-property/${PROPERTY_ID}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    let property = new Property({
      name: 'Beautiful House in Detroit',
      agency: AGENCY1_ID,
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
      location: LOCATION1_ID,
      address: '',
      price: 1000,
      hidden: true,
      cancellation: 0,
      available: false,
      rentalTerm: movininTypes.RentalTerm.Daily,
    })
    await property.save()
    res = await request(app)
      .delete(`/api/delete-property/${property._id.toString()}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    property = new Property({
      name: 'Beautiful House in Detroit',
      agency: AGENCY1_ID,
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
      location: LOCATION1_ID,
      address: '',
      price: 1000,
      hidden: true,
      cancellation: 0,
      available: false,
      rentalTerm: movininTypes.RentalTerm.Daily,
    })
    await property.save()
    res = await request(app)
      .delete(`/api/delete-property/${property._id.toString()}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(200)

    res = await request(app)
      .delete(`/api/delete-property/${testHelper.GetRandromObjectIdAsString()}`)
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(204)

    res = await request(app)
      .delete('/api/delete-property/0')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    res = await request(app)
      .delete('/api/delete-property/0')
      .set(env.X_ACCESS_TOKEN, token)
    expect(res.statusCode).toBe(400)

    await testHelper.signout(token)
  })
})
