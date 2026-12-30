import 'dotenv/config'
import { jest } from '@jest/globals'
import request from 'supertest'
import { nanoid } from 'nanoid'
import * as movininTypes from ':movinin-types'
import app from '../src/app'
import * as databaseHelper from '../src/utils/databaseHelper'
import * as testHelper from './testHelper'
import * as env from '../src/config/env.config'
import Booking from '../src/models/Booking'
import User from '../src/models/User'
import Property from '../src/models/Property'
import Notification from '../src/models/Notification'
import NotificationCounter from '../src/models/NotificationCounter'

//
// Connecting and initializing the database before running the test suite
//
beforeAll(async () => {
  testHelper.initializeLogger()

  await databaseHelper.connect(env.DB_URI, false, false)
})

//
// Closing and cleaning the database connection after running the test suite
//
afterAll(async () => {
  await databaseHelper.close()
})

describe('POST /api/create-checkout-session', () => {
  it('should create checkout session', async () => {
    jest.resetModules()
    await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
      default: {
        customers: {
          list: jest.fn(() =>
            Promise.resolve({
              data: [{ id: 'cus_123', email: receiptEmail }],
            })
          ),
          create: jest.fn(() =>
            Promise.resolve({
              id: 'cus_new_456',
              email: 'new@example.com',
              name: 'John Doe',
            })
          ),
        },
        checkout: {
          sessions: {
            create: jest.fn(() =>
              Promise.resolve({
                id: 'cs_test_123',
                status: 'open',
                url: 'https://mocked-stripe-session.com',
                client_secret: nanoid(),
              })
            ),
          },
        },
      },
    }))
    let stripeAPI = (await import('../src/payment/stripe.js')).default

    let session = await stripeAPI.checkout.sessions.create({})

    expect(session.id).toBe('cs_test_123')
    expect(stripeAPI.checkout.sessions.create).toHaveBeenCalled()

    // test success (create checkout session with non existant user)
    let receiptEmail = testHelper.GetRandomEmail()
    let payload: movininTypes.CreatePaymentPayload = {
      amount: 234,
      currency: env.BASE_CURRENCY.toLowerCase(),
      receiptEmail,
      customerName: 'John Doe',
      locale: 'en',
      name: 'BMW X1',
      description: 'movinin Testing Service',
    }
    let res = await request(app)
      .post('/api/create-checkout-session')
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body.sessionId).not.toBeNull()
    expect(res.body.customerId).not.toBeNull()

    // test failure (create checkout session in a non-base currency)
    res = await request(app)
      .post('/api/create-checkout-session')
      .send({ ...payload, currency: env.BASE_CURRENCY.toLowerCase() === 'usd' ? 'eur' : 'usd' })
    expect(res.statusCode).toBe(400)
    expect(res.text).toContain('Payment currency mismatch')

    // test success (create checkout session with existant user)
    try {
      res = await request(app)
        .post('/api/create-checkout-session')
        .send(payload)
      expect(res.statusCode).toBe(200)
      expect(res.body.sessionId).not.toBeNull()
      expect(res.body.customerId).not.toBeNull()
    } catch (err) {
      console.error(err)
    } finally {
      // const customers = await stripeAPI.customers.list({ email: receiptEmail })
      // if (customers.data.length > 0) {
      //   for (const customer of customers.data) {
      //     await stripeAPI.customers.del(customer._id.toString())
      //   }
      // }
    }

    // test success (create new user)
    jest.resetModules()
    await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
      default: {
        customers: {
          list: jest.fn(() =>
            Promise.resolve({
              data: [],
            })
          ),
          create: jest.fn(() =>
            Promise.resolve({
              id: 'cus_new_456',
              email: 'new@example.com',
              name: 'John Doe',
            })
          ),
        },
        checkout: {
          sessions: {
            create: jest.fn(() =>
              Promise.resolve({
                id: 'cs_test_123',
                status: 'open',
                url: 'https://mocked-stripe-session.com',
                client_secret: nanoid(),
              })
            ),
          },
        },
      },
    }))
    stripeAPI = (await import('../src/payment/stripe.js')).default

    session = await stripeAPI.checkout.sessions.create({})

    expect(session.id).toBe('cs_test_123')
    expect(stripeAPI.checkout.sessions.create).toHaveBeenCalled()

    // test success (create checkout session with non existant user)
    receiptEmail = testHelper.GetRandomEmail()
    res = await request(app)
      .post('/api/create-checkout-session')
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body.sessionId).not.toBeNull()
    expect(res.body.customerId).not.toBeNull()

    // test failure (create checkout sessions failure)
    jest.resetModules()
    await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
      default: {
        customers: {
          list: jest.fn(() =>
            Promise.reject(new Error('Stripe error'))
          ),
          create: jest.fn(() =>
            Promise.resolve({
              id: 'cus_new_456',
              email: 'new@example.com',
              name: 'John Doe',
            })
          ),
        },
        checkout: {
          sessions: {
            create: jest.fn(() =>
              Promise.resolve({
                id: 'cs_test_123',
                status: 'open',
                url: 'https://mocked-stripe-session.com',
                client_secret: nanoid(),
              })
            ),
          },
        },
      },
    }))
    stripeAPI = (await import('../src/payment/stripe.js')).default
    payload.receiptEmail = 'xxxxxxxxxxxxxxx'
    res = await request(app)
      .post('/api/create-checkout-session')
      .send(payload)
    expect(res.statusCode).toBe(400)
    expect(res.body).toStrictEqual({})
  })
})

describe('POST /api/check-checkout-session/:sessionId', () => {
  it('should check checkout session', async () => {
    const baseCurrency = env.BASE_CURRENCY.toLowerCase()

    // test failure (checkout session does not exist)
    let res = await request(app)
      .post('/api/check-checkout-session/xxxxxxxxxx')
    expect(res.statusCode).toBe(204)

    // test failure (checkout session exists but booking does not exist)
    const sessionId = nanoid()
    res = await request(app)
      .post(`/api/check-checkout-session/${sessionId}`)
    expect(res.statusCode).toBe(204)

    const expireAt = new Date()
    expireAt.setSeconds(expireAt.getSeconds() + env.BOOKING_EXPIRE_AT)
    const from = new Date()
    from.setDate(from.getDate() + 1)
    const to = new Date(from)
    to.setDate(to.getDate() + 3)

    const agencyName = nanoid()
    const agencyId = await testHelper.createAgency(`${agencyName}@test.movinin.ma`, agencyName)
    const renter = new User({
      fullName: 'renter',
      email: testHelper.GetRandomEmail(),
      language: testHelper.LANGUAGE,
      type: movininTypes.UserType.User,
    })
    await renter.save()

    const property = new Property({
      name: 'Beautiful House in Detroit',
      agency: agencyId,
      type: movininTypes.PropertyType.House,
      description: '<p>Sed ut perspiciatis unde omnis iste natus error sit voluptatem accusantium rem aperiam, veritatis et quasi.</p>',
      image: 'image.png',
      images: ['image.png'],
      bedrooms: 3,
      bathrooms: 2,
      kitchens: 1,
      parkingSpaces: 1,
      size: 200,
      petsAllowed: false,
      furnished: true,
      aircon: true,
      minimumAge: 21,
      location: testHelper.GetRandromObjectId(),
      address: '',
      price: 4000,
      hidden: true,
      cancellation: 0,
      available: false,
      rentalTerm: movininTypes.RentalTerm.Monthly,
    })
    await property.save()

    const locationId = await testHelper.createLocation('location en', 'location fr', testHelper.GetRandromObjectIdAsString())

    let booking = new Booking({
      agency: agencyId,
      property: property._id.toString(),
      renter: renter._id.toString(),
      location: locationId,
      from: new Date(2024, 2, 1),
      to: new Date(2024, 2, 4),
      status: movininTypes.BookingStatus.Void,
      sessionId,
      expireAt,
      cancellation: true,
      amendments: true,
      theftProtection: false,
      collisionDamageWaiver: false,
      fullInsurance: false,
      price: 312,
      additionalDriver: true,
    })
    let booking2: typeof booking | undefined
    let booking3: typeof booking | undefined
    try {
      await booking.save()

      // test success
      jest.resetModules()
      await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
        default: {
          checkout: {
            sessions: {
              retrieve: jest.fn(() => Promise.resolve({ payment_status: 'paid', amount_total: 31200, currency: baseCurrency })),
            },
          },
        },
      }))

      let stripeAPI = (await import('../src/payment/stripe.js')).default

      await expect(stripeAPI.checkout.sessions.retrieve('123')).resolves.toStrictEqual({ payment_status: 'paid', amount_total: 31200, currency: baseCurrency })
      expect(stripeAPI.checkout.sessions.retrieve).toHaveBeenCalledWith('123')

      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId}`)
      expect(res.statusCode).toBe(200)
      await testHelper.deleteNotifications(booking._id.toString())

      // test failure (booking not found)
      res = await request(app)
        .post(`/api/check-checkout-session/${nanoid()}`)
      expect(res.statusCode).toBe(204)

      // test success (deposit)
      await booking.deleteOne()
      booking = new Booking({
        agency: agencyId,
        property: property._id.toString(),
        renter: renter._id.toString(),
        location: locationId,
        from: new Date(2024, 2, 1),
        to: new Date(2024, 2, 4),
        status: movininTypes.BookingStatus.Deposit,
        sessionId,
        expireAt,
        cancellation: true,
        amendments: true,
        theftProtection: false,
        collisionDamageWaiver: false,
        fullInsurance: false,
        price: 312,
        additionalDriver: true,
      })
      await booking.save()
      jest.resetModules()
      await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
        default: {
          checkout: {
            sessions: {
              retrieve: jest.fn(() => Promise.resolve({ payment_status: 'paid', amount_total: 31200, currency: baseCurrency })),
            },
          },
        },
      }))
      stripeAPI = (await import('../src/payment/stripe.js')).default
      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId}`)
      expect(res.statusCode).toBe(200)
      await testHelper.deleteNotifications(booking._id.toString())

      // test failure (amount mismatch)
      await booking.deleteOne()
      booking = new Booking({
        agency: agencyId,
        property: property._id.toString(),
        renter: renter._id.toString(),
        location: locationId,
        from: new Date(2024, 2, 1),
        to: new Date(2024, 2, 4),
        status: movininTypes.BookingStatus.Void,
        sessionId,
        expireAt,
        cancellation: true,
        amendments: true,
        theftProtection: false,
        collisionDamageWaiver: false,
        fullInsurance: false,
        price: 312,
        additionalDriver: true,
      })
      await booking.save()
      jest.resetModules()
      await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
        default: {
          checkout: {
            sessions: {
              retrieve: jest.fn(() => Promise.resolve({ payment_status: 'paid', amount_total: 1000, currency: baseCurrency })),
            },
          },
        },
      }))
      stripeAPI = (await import('../src/payment/stripe.js')).default
      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId}`)
      expect(res.statusCode).toBe(400)
      expect(res.text).toContain('Payment amount mismatch')
      let unconfirmedBooking = await Booking.findById(booking._id)
      expect(unconfirmedBooking?.status).not.toBe(movininTypes.BookingStatus.Paid)

      // test failure (currency mismatch)
      const invalidCurrency = baseCurrency === 'usd' ? 'eur' : 'usd'
      jest.resetModules()
      await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
        default: {
          checkout: {
            sessions: {
              retrieve: jest.fn(() => Promise.resolve({ payment_status: 'paid', amount_total: 31200, currency: invalidCurrency })),
            },
          },
        },
      }))
      stripeAPI = (await import('../src/payment/stripe.js')).default
      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId}`)
      expect(res.statusCode).toBe(400)
      expect(res.text).toContain('Payment currency mismatch')
      unconfirmedBooking = await Booking.findById(booking._id)
      expect(unconfirmedBooking?.status).not.toBe(movininTypes.BookingStatus.Paid)

      // test failure (stripe order error)
      await booking.deleteOne()
      booking = new Booking({
        agency: agencyId,
        property: property._id.toString(),
        renter: renter._id.toString(),
        location: locationId,
        from: new Date(2024, 2, 1),
        to: new Date(2024, 2, 4),
        status: movininTypes.BookingStatus.Void,
        sessionId,
        expireAt,
        cancellation: true,
        amendments: true,
        theftProtection: false,
        collisionDamageWaiver: false,
        fullInsurance: false,
        price: 312,
        additionalDriver: true,
      })
      await booking.save()
      jest.resetModules()
      await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
        default: {
          checkout: {
            sessions: {
              retrieve: jest.fn(() => Promise.reject(new Error('Simulated error'))),
            },
          },
        },
      }))

      stripeAPI = (await import('../src/payment/stripe.js')).default

      await expect(stripeAPI.checkout.sessions.retrieve('123')).rejects.toThrow('Simulated error')
      expect(stripeAPI.checkout.sessions.retrieve).toHaveBeenCalledWith('123')

      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId}`)
      expect(res.statusCode).toBe(204)
      jest.resetModules()

      // test failure (booking exists, order does not exist)
      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId}`)
      expect(res.statusCode).toBe(204)

      // test failure (payment canceled)
      // res = await request(app)
      //   .post('/api/create-checkout-session')
      //   .send(payload)
      // expect(res.statusCode).toBe(200)
      // const { sessionId: sessionId2 } = res.body
      const sessionId2 = nanoid()
      booking2 = new Booking({
        agency: agencyId,
        property: property._id.toString(),
        renter: renter._id.toString(),
        location: locationId,
        from: new Date(2024, 2, 1),
        to: new Date(2024, 2, 4),
        status: movininTypes.BookingStatus.Void,
        sessionId: sessionId2,
        expireAt,
        cancellation: true,
        amendments: true,
        theftProtection: false,
        collisionDamageWaiver: false,
        fullInsurance: false,
        price: 312,
        additionalDriver: true,
      })
      await booking2.save()
      jest.resetModules()
      await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
        default: {
          checkout: {
            sessions: {
              retrieve: jest.fn(() => Promise.resolve({ payment_status: 'canceled' })),
            },
          },
        },
      }))

      stripeAPI = (await import('../src/payment/stripe.js')).default

      await expect(stripeAPI.checkout.sessions.retrieve('123')).resolves.toStrictEqual({ payment_status: 'canceled' })
      expect(stripeAPI.checkout.sessions.retrieve).toHaveBeenCalledWith('123')

      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId2}`)
      expect(res.statusCode).toBe(400)
      const b = await Booking.findById(booking2._id.toString())
      expect(b).toBeFalsy()
      booking2 = undefined
      jest.resetModules()

      // test failure (missing members)
      const sessionId3 = nanoid()
      booking3 = new Booking({
        agency: agencyId,
        property: testHelper.GetRandromObjectId(),
        renter: renter._id.toString(),
        location: locationId,
        from: new Date(2024, 2, 1),
        to: new Date(2024, 2, 4),
        status: movininTypes.BookingStatus.Void,
        sessionId: sessionId3,
        expireAt,
        cancellation: true,
        amendments: true,
        theftProtection: false,
        collisionDamageWaiver: false,
        fullInsurance: false,
        price: 312,
        additionalDriver: true,
      })
      await booking3.save()
      jest.resetModules()
      await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
        default: {
          checkout: {
            sessions: {
              retrieve: jest.fn(() => Promise.resolve({ payment_status: 'paid', amount_total: 31200, currency: baseCurrency })),
            },
          },
        },
      }))

      stripeAPI = (await import('../src/payment/stripe.js')).default

      await expect(stripeAPI.checkout.sessions.retrieve('123')).resolves.toStrictEqual({ payment_status: 'paid', amount_total: 31200, currency: baseCurrency })
      expect(stripeAPI.checkout.sessions.retrieve).toHaveBeenCalledWith('123')

      // property missing
      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId3}`)
      expect(res.statusCode).toBe(400)
      // agency missing
      await booking3.deleteOne()
      booking3 = new Booking({
        agency: testHelper.GetRandromObjectId(),
        property: property._id.toString(),
        renter: renter._id.toString(),
        location: locationId,
        from: new Date(2024, 2, 1),
        to: new Date(2024, 2, 4),
        status: movininTypes.BookingStatus.Void,
        sessionId: sessionId3,
        expireAt,
        cancellation: true,
        amendments: true,
        theftProtection: false,
        collisionDamageWaiver: false,
        fullInsurance: false,
        price: 312,
        additionalDriver: true,
      })
      await booking3.save()
      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId3}`)
      expect(res.statusCode).toBe(400)
      // renter missing
      await booking3.deleteOne()
      booking3 = new Booking({
        agency: agencyId,
        property: property._id.toString(),
        renter: testHelper.GetRandromObjectId(),
        location: locationId,
        from: new Date(2024, 2, 1),
        to: new Date(2024, 2, 4),
        status: movininTypes.BookingStatus.Void,
        sessionId: sessionId3,
        expireAt,
        cancellation: true,
        amendments: true,
        theftProtection: false,
        collisionDamageWaiver: false,
        fullInsurance: false,
        price: 312,
        additionalDriver: true,
      })
      await booking3.save()
      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId3}`)
      expect(res.statusCode).toBe(400)
      // location missing
      await booking3.deleteOne()
      booking3 = new Booking({
        agency: agencyId,
        property: property._id.toString(),
        renter: renter,
        location: testHelper.GetRandromObjectId(),
        from: new Date(2024, 2, 1),
        to: new Date(2024, 2, 4),
        status: movininTypes.BookingStatus.Void,
        sessionId: sessionId3,
        expireAt,
        cancellation: true,
        amendments: true,
        theftProtection: false,
        collisionDamageWaiver: false,
        fullInsurance: false,
        price: 312,
        additionalDriver: true,
      })
      await booking3.save()
      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId3}`)
      expect(res.statusCode).toBe(400)
      jest.resetModules()
    } catch (err) {
      console.error(err)
      throw new Error(`Error during /api/check-checkout-session/: ${err}`)
    } finally {
      await booking.deleteOne()
      if (booking2) {
        await booking2.deleteOne()
      }
      if (booking3) {
        await booking3.deleteOne()
      }
      await property.deleteOne()
      await renter.deleteOne()
      await Notification.deleteMany({ user: renter._id.toString() })
      await NotificationCounter.deleteMany({ user: renter._id.toString() })
      await testHelper.deleteLocation(locationId)
      await testHelper.deleteAgency(agencyId)
    }

    // test failure (lost db connection)
    try {
      databaseHelper.close()
      res = await request(app)
        .post(`/api/check-checkout-session/${sessionId}`)
      expect(res.statusCode).toBe(400)
    } catch (err) {
      console.error(err)
    } finally {
      const dbRes = await databaseHelper.connect(env.DB_URI, false, false)
      expect(dbRes).toBeTruthy()
    }
  })
})

it('should reject reusing a paid checkout session payment intent for another booking', async () => {
  const baseCurrency = env.BASE_CURRENCY.toLowerCase()
  const sessionId = nanoid()
  const paymentIntentId = `pi_${nanoid()}`
  const expireAt = new Date()
  expireAt.setSeconds(expireAt.getSeconds() + env.BOOKING_EXPIRE_AT)

  const agencyName = nanoid()
  const agencyId = await testHelper.createAgency(`${agencyName}@test.movinin.ma`, agencyName)
  const renter = new User({
    fullName: 'renter',
    email: testHelper.GetRandomEmail(),
    language: testHelper.LANGUAGE,
    type: movininTypes.UserType.User,
  })
  await renter.save()

  const property = new Property({
    name: 'Replay Test House',
    agency: agencyId,
    type: movininTypes.PropertyType.House,
    description: '<p>Test</p>',
    image: 'image.png',
    images: ['image.png'],
    bedrooms: 2,
    bathrooms: 1,
    kitchens: 1,
    parkingSpaces: 1,
    size: 100,
    petsAllowed: false,
    furnished: true,
    aircon: true,
    minimumAge: 21,
    location: testHelper.GetRandromObjectId(),
    address: '',
    price: 300,
    hidden: true,
    cancellation: 0,
    available: false,
    rentalTerm: movininTypes.RentalTerm.Daily,
  })
  await property.save()

  const locationId = await testHelper.createLocation('location en', 'location fr', testHelper.GetRandromObjectIdAsString())

  const firstBooking = new Booking({
    agency: agencyId,
    property: property._id.toString(),
    renter: renter._id.toString(),
    location: locationId,
    from: new Date(2027, 5, 1),
    to: new Date(2027, 5, 4),
    status: movininTypes.BookingStatus.Void,
    sessionId,
    expireAt,
    cancellation: false,
    price: 300,
  })
  await firstBooking.save()

  const secondBooking = new Booking({
    agency: agencyId,
    property: property._id.toString(),
    renter: renter._id.toString(),
    location: locationId,
    from: new Date(2027, 5, 10),
    to: new Date(2027, 5, 13),
    status: movininTypes.BookingStatus.Void,
    sessionId,
    expireAt,
    cancellation: false,
    price: 300,
  })
  await secondBooking.save()

  try {
    jest.resetModules()
    await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
      default: {
        checkout: {
          sessions: {
            retrieve: jest.fn(() => Promise.resolve({
              payment_status: 'paid',
              amount_total: 30000,
              currency: baseCurrency,
              payment_intent: paymentIntentId,
            })),
          },
        },
      },
    }))

    // First booking succeeds and binds paymentIntentId
    const firstRes = await request(app).post(`/api/check-checkout-session/${sessionId}`)
    expect(firstRes.statusCode).toBe(200)
    const savedFirst = await Booking.findById(firstBooking._id)
    expect(savedFirst?.status).toBe(movininTypes.BookingStatus.Paid)
    expect(savedFirst?.paymentIntentId).toBe(paymentIntentId)

    // Second booking using the same session/payment_intent is rejected
    const secondRes = await request(app).post(`/api/check-checkout-session/${sessionId}`)
    expect(secondRes.statusCode).toBe(400)
    expect(secondRes.text).toContain('already been used')
    const savedSecond = await Booking.findById(secondBooking._id)
    expect(savedSecond?.status).toBe(movininTypes.BookingStatus.Void)
  } finally {
    await testHelper.deleteNotifications(firstBooking._id.toString())
    await Booking.deleteMany({ _id: { $in: [firstBooking._id, secondBooking._id] } })
    await property.deleteOne()
    await renter.deleteOne()
    await Notification.deleteMany({ user: renter._id.toString() })
    await NotificationCounter.deleteMany({ user: renter._id.toString() })
    await testHelper.deleteLocation(locationId)
    await testHelper.deleteAgency(agencyId)
    jest.resetModules()
  }
})

describe('POST /api/create-payment-intent', () => {
  it('should create payment intents', async () => {
    jest.resetModules()
    const receiptEmail = testHelper.GetRandomEmail()
    await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
      default: {
        customers: {
          list: jest.fn(() =>
            Promise.resolve({
              data: [{ id: 'cus_123', email: receiptEmail }],
            })
          ),
          create: jest.fn(() =>
            Promise.resolve({
              id: 'cus_new_456',
              email: 'new@example.com',
              name: 'John Doe',
            })
          ),
        },
        paymentIntents: {
          create: jest.fn(() =>
            Promise.resolve({
              id: 'pi_123456',
              status: 'succeeded',
              clientSecret: nanoid(),
            })
          ),
        },
      },
    }))
    let stripeAPI = (await import('../src/payment/stripe.js')).default

    let customer = await stripeAPI.customers.create({
      email: 'new@example.com',
      name: 'John Doe',
    })

    expect(customer.id).toBe('cus_new_456')
    expect(stripeAPI.customers.create).toHaveBeenCalled()

    //
    // Test create payment intent with non existant user
    //
    const payload: movininTypes.CreatePaymentPayload = {
      amount: 234,
      currency: env.BASE_CURRENCY.toLowerCase(),
      receiptEmail,
      customerName: 'John Doe',
      locale: 'en',
      name: 'movinin Testing Service',
      description: '',
    }
    let res = await request(app)
      .post('/api/create-payment-intent')
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body.paymentIntentId).not.toBeNull()
    expect(res.body.customerId).not.toBeNull()

    //
    // Test create payment intent in a non-base currency
    //
    res = await request(app)
      .post('/api/create-payment-intent')
      .send({ ...payload, currency: env.BASE_CURRENCY.toLowerCase() === 'usd' ? 'eur' : 'usd' })
    expect(res.statusCode).toBe(400)
    expect(res.text).toContain('Payment currency mismatch')

    //
    // Test create payment intent with existant user
    //
    try {
      res = await request(app)
        .post('/api/create-payment-intent')
        .send(payload)
      expect(res.statusCode).toBe(200)
      expect(res.body.paymentIntentId).not.toBeNull()
      expect(res.body.customerId).not.toBeNull()
    } catch (err) {
      console.error(err)
    } finally {
      // const customers = await stripeAPI.customers.list({ email: receiptEmail })
      // if (customers.data.length > 0) {
      //   for (const customer of customers.data) {
      //     await stripeAPI.customers.del(customer._id.toString())
      //   }
      // }
    }

    //
    // Test success (create user)
    //
    jest.resetModules()
    await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
      default: {
        customers: {
          list: jest.fn(() =>
            Promise.resolve({
              data: [],
            })
          ),
          create: jest.fn(() =>
            Promise.resolve({
              id: 'cus_new_456',
              email: 'new@example.com',
              name: 'John Doe',
            })
          ),
        },
        paymentIntents: {
          create: jest.fn(() =>
            Promise.resolve({
              id: 'pi_123456',
              status: 'succeeded',
              clientSecret: nanoid(),
            })
          ),
        },
      },
    }))
    stripeAPI = (await import('../src/payment/stripe.js')).default

    customer = await stripeAPI.customers.create({
      email: 'new@example.com',
      name: 'John Doe',
    })

    expect(customer.id).toBe('cus_new_456')
    expect(stripeAPI.customers.create).toHaveBeenCalled()
    res = await request(app)
      .post('/api/create-payment-intent')
      .send(payload)
    expect(res.statusCode).toBe(200)
    expect(res.body.paymentIntentId).not.toBeNull()
    expect(res.body.customerId).not.toBeNull()

    //
    // Test create payment intent failure
    //
    jest.resetModules()
    await jest.unstable_mockModule('../src/payment/stripe.js', () => ({
      default: {
        customers: {
          list: jest.fn(() =>
            Promise.reject(new Error('Stripe Error'))
          ),
          create: jest.fn(() =>
            Promise.resolve({
              id: 'cus_new_456',
              email: 'new@example.com',
              name: 'John Doe',
            })
          ),
        },
        paymentIntents: {
          create: jest.fn(() =>
            Promise.resolve({
              id: 'pi_123456',
              status: 'succeeded',
              clientSecret: nanoid(),
            })
          ),
        },
      },
    }))
    stripeAPI = (await import('../src/payment/stripe.js')).default

    payload.receiptEmail = 'xxxxxxxxxxxxxxx'
    res = await request(app)
      .post('/api/create-payment-intent')
      .send(payload)
    expect(res.statusCode).toBe(400)
    expect(res.body).toStrictEqual({})
  })
})
