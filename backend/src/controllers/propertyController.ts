import asyncFs from 'node:fs/promises'
import path from 'node:path'
import { nanoid } from 'nanoid'
import escapeStringRegexp from 'escape-string-regexp'
import mongoose from 'mongoose'
import { Request, Response } from 'express'
import * as movininTypes from ':movinin-types'
import * as movininHelper from ':movinin-helper'
import Booking from '../models/Booking'
import Property from '../models/Property'
import User from '../models/User'
import i18n from '../lang/i18n'
import * as env from '../config/env.config'
import * as helper from '../utils/helper'
import * as fileHelper from '../utils/fileHelper'
import * as logger from '../utils/logger'
import Location from '../models/Location'

/**
 * Create a Property.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const create = async (req: Request, res: Response) => {
  const { body }: { body: movininTypes.CreatePropertyPayload } = req

  try {
    const sessionUserId = req.user?._id
    const sessionUser = sessionUserId ? await User.findById(sessionUserId) : null
    if (!sessionUser || (sessionUser.type !== movininTypes.UserType.Admin && sessionUser.type !== movininTypes.UserType.Agency)) {
      logger.error(`[property.create] Unauthorized attempt to create property by user ${sessionUserId}`)
      res.status(403).send('Forbidden: You cannot create a property')
      return
    }

    if (sessionUser.type === movininTypes.UserType.Agency) {
      body.agency = sessionUser._id.toString()
    }

    const {
      name,
      type,
      agency,
      description,
      image: imageFile,
      images,
      bedrooms,
      bathrooms,
      kitchens,
      parkingSpaces,
      size,
      petsAllowed,
      furnished,
      minimumAge,
      location,
      address,
      latitude,
      longitude,
      price,
      hidden,
      cancellation,
      aircon,
      rentalTerm,
    } = body

    const _property = {
      name,
      type,
      agency,
      description,
      bedrooms,
      bathrooms,
      kitchens,
      parkingSpaces,
      size,
      petsAllowed,
      furnished,
      minimumAge,
      location,
      address,
      latitude,
      longitude,
      price,
      hidden,
      cancellation,
      aircon,
      rentalTerm,
    }

    const property = new Property(_property)
    await property.save()

    const movedFiles: string[] = []
    const cleanup = async () => {
      for (const movedFile of movedFiles) {
        await fileHelper.safeUnlink(env.CDN_PROPERTIES, movedFile, 'property.create')
      }
      await Property.deleteOne({ _id: property._id })
    }

    // 1. MAIN IMAGE
    if (!imageFile) {
      await cleanup()
      const err = 'Image file is required'
      logger.error(i18n.t('ERROR'), err)
      res.status(400).send(i18n.t('ERROR') + err)
      return
    }

    const sourceImagePath = fileHelper.resolveSafeFilePath(env.CDN_TEMP_PROPERTIES, imageFile)
    if (!sourceImagePath) {
      await cleanup()
      const err = 'Invalid image filename'
      logger.warn(`[property.create] Directory traversal attempt: ${imageFile}`)
      res.status(400).send(i18n.t('ERROR') + err)
      return
    }

    if (!(await helper.pathExists(sourceImagePath))) {
      await cleanup()
      const err = 'Image file not found'
      logger.error(i18n.t('ERROR'), err)
      res.status(400).send(i18n.t('ERROR') + err)
      return
    }

    const mainExt = path.extname(imageFile).toLowerCase()
    if (!env.allowedImageExtensions.includes(mainExt)) {
      await cleanup()
      const err = 'Invalid image type'
      res.status(400).send(i18n.t('ERROR') + err)
      return
    }

    const mainFilename = `${property._id}_${Date.now()}${mainExt}`
    const mainDestPath = fileHelper.resolveSafeFilePath(env.CDN_PROPERTIES, mainFilename)
    if (!mainDestPath) {
      await cleanup()
      const err = 'Invalid destination path'
      logger.warn(`[property.create] Destination path escape attempt: ${mainFilename}`)
      res.status(400).send(i18n.t('ERROR') + err)
      return
    }

    try {
      await asyncFs.rename(sourceImagePath, mainDestPath)
      movedFiles.push(mainFilename)
    } catch (renameErr) {
      await cleanup()
      throw renameErr
    }
    property.image = mainFilename

    // 2. ADDITIONAL IMAGES
    property.images = []

    if (images && Array.isArray(images)) {
      let i = 1

      for (const img of images) {
        const sourceImgPath = fileHelper.resolveSafeFilePath(env.CDN_TEMP_PROPERTIES, img)
        if (!sourceImgPath) {
          await cleanup()
          const err = 'Invalid image filename'
          logger.warn(`[property.create] Directory traversal attempt: ${img}`)
          res.status(400).send(i18n.t('ERROR') + err)
          return
        }

        if (!(await helper.pathExists(sourceImgPath))) {
          await cleanup()
          const err = 'Image file not found'
          logger.error(i18n.t('ERROR'), err)
          res.status(400).send(i18n.t('ERROR') + err)
          return
        }

        const ext = path.extname(img).toLowerCase()
        if (!env.allowedImageExtensions.includes(ext)) {
          await cleanup()
          const err = 'Invalid image type'
          res.status(400).send(i18n.t('ERROR') + err)
          return
        }

        const filename = `${property._id}_${nanoid()}_${Date.now()}_${i}${ext}`
        const destPath = fileHelper.resolveSafeFilePath(env.CDN_PROPERTIES, filename)
        if (!destPath) {
          await cleanup()
          const err = 'Invalid destination path'
          logger.warn(`[property.create] Destination path escape attempt: ${filename}`)
          res.status(400).send(i18n.t('ERROR') + err)
          return
        }

        try {
          await asyncFs.rename(sourceImgPath, destPath)
          movedFiles.push(filename)
        } catch (renameErr) {
          await cleanup()
          throw renameErr
        }
        property.images.push(filename)

        i += 1
      }
    }

    await property.save()
    res.json(property)
  } catch (err) {
    logger.error(`[property.create] ${i18n.t('ERROR')} ${JSON.stringify(body)}`, err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Update a Property.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const update = async (req: Request, res: Response) => {
  const { body }: { body: movininTypes.UpdatePropertyPayload } = req
  const { _id } = body

  try {
    if (!helper.isValidObjectId(_id)) {
      throw new Error('body._id is not valid')
    }
    const property = await Property.findById(_id)

    if (property) {
      // begin of security check
      const sessionUserId = req.user?._id
      const sessionUser = await User.findById(sessionUserId)
      if (!sessionUser || sessionUser.type === movininTypes.UserType.User || (sessionUser.type === movininTypes.UserType.Agency && property.agency?.toString() !== sessionUserId)) {
        logger.error(`[property.update] Unauthorized attempt to update property ${property._id} by user ${sessionUserId}`)
        res.status(403).send('Forbidden: You cannot update this property')
        return
      }
      // end of security check

      const {
        name,
        type,
        agency,
        description,
        available,
        image,
        images,
        bedrooms,
        bathrooms,
        kitchens,
        parkingSpaces,
        size,
        petsAllowed,
        furnished,
        minimumAge,
        location,
        address,
        latitude,
        longitude,
        price,
        hidden,
        cancellation,
        aircon,
        rentalTerm,
        blockOnPay,
      } = body

      property.name = name
      property.type = type as movininTypes.PropertyType
      property.agency = sessionUser.type === movininTypes.UserType.Agency
        ? sessionUser._id
        : new mongoose.Types.ObjectId(agency)
      property.description = description
      property.available = available
      property.bedrooms = bedrooms
      property.bathrooms = bathrooms
      property.kitchens = kitchens
      property.parkingSpaces = parkingSpaces
      property.size = size
      property.petsAllowed = petsAllowed
      property.furnished = furnished
      property.minimumAge = minimumAge
      property.location = new mongoose.Types.ObjectId(location)
      property.address = address
      property.latitude = latitude
      property.longitude = longitude
      property.price = price
      property.hidden = hidden
      property.cancellation = cancellation
      property.aircon = aircon
      property.rentalTerm = rentalTerm as movininTypes.RentalTerm
      property.blockOnPay = blockOnPay

      // 1. MAIN IMAGE
      if (image && image !== property.image) {
        await fileHelper.safeUnlink(env.CDN_PROPERTIES, property.image, 'property.update')

        const tempImagePath = fileHelper.resolveSafeFilePath(env.CDN_TEMP_PROPERTIES, image)
        if (!tempImagePath) {
          throw new Error('Invalid image filename')
        }
        if (!(await helper.pathExists(tempImagePath))) {
          throw new Error('Image file not found')
        }

        const ext = path.extname(image).toLowerCase()
        if (!env.allowedImageExtensions.includes(ext)) {
          throw new Error('Invalid image type')
        }

        const filename = `${property._id}_${Date.now()}${ext}`
        const destPath = fileHelper.resolveSafeFilePath(env.CDN_PROPERTIES, filename)
        if (!destPath) {
          throw new Error('Invalid destination path')
        }

        await asyncFs.rename(tempImagePath, destPath)
        property.image = filename
      }

      // 2. DELETE DELETED IMAGES
      const updatedImages: string[] = []
      if (images && property.images) {
        for (const img of property.images) {
          if (!images.includes(img)) {
            await fileHelper.safeUnlink(env.CDN_PROPERTIES, img, 'property.update')
          } else {
            updatedImages.push(img)
          }
        }
      }
      property.images = updatedImages

      // 3. ADD NEW IMAGES
      if (images) {
        let i = 1
        for (const img of images) {
          if (!property.images.includes(img)) {
            const tempImgPath = fileHelper.resolveSafeFilePath(env.CDN_TEMP_PROPERTIES, img)
            if (!tempImgPath) {
              throw new Error('Invalid image filename')
            }

            const ext = path.extname(img).toLowerCase()
            if (!env.allowedImageExtensions.includes(ext)) {
              throw new Error('Invalid image type')
            }

            const filename = `${property._id}_${nanoid()}_${Date.now()}_${i}${ext}`
            const destPath = fileHelper.resolveSafeFilePath(env.CDN_PROPERTIES, filename)
            if (!destPath) {
              throw new Error('Invalid destination path')
            }

            if (await helper.pathExists(tempImgPath)) {
              await asyncFs.rename(tempImgPath, destPath)
              property.images.push(filename)
            }
          }
          i += 1
        }
      }

      // 4. SAVE PROPERTY
      await property.save()
      res.json(property)
      return
    }

    logger.error('[property.update] Property not found:', _id)
    res.sendStatus(204)
  } catch (err) {
    logger.error(`[property.update] ${i18n.t('ERROR')} ${_id}`, err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Check if a Property is related to a Booking.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const checkProperty = async (req: Request, res: Response) => {
  const { id } = req.params as { id: string }

  try {
    const _id = new mongoose.Types.ObjectId(id)
    const count = await Booking
      .find({ property: _id })
      .limit(1)
      .countDocuments()

    if (count === 1) {
      res.sendStatus(200)
      return
    }

    res.sendStatus(204)
  } catch (err) {
    logger.error(`[property.check] ${i18n.t('ERROR')} ${id}`, err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Delete a Property.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const deleteProperty = async (req: Request, res: Response) => {
  const { id } = req.params

  try {
    const property = await Property.findById(id)
    if (property) {
      // begin of security check
      const sessionUserId = req.user?._id
      const sessionUser = await User.findById(sessionUserId)
      if (!sessionUser || (sessionUser.type === movininTypes.UserType.Agency && property.agency?.toString() !== sessionUserId)) {
        logger.error(`[property.delete] Unauthorized attempt to delete property ${property._id} by user ${sessionUserId}`)
        res.status(403).send('Forbidden: You cannot delete this property')
        return
      }
      // end of security check

      await Property.deleteOne({ _id: id })

      await fileHelper.safeUnlink(env.CDN_PROPERTIES, property.image, 'property.delete')

      if (Array.isArray(property.images)) {
        for (const imageName of property.images) {
          await fileHelper.safeUnlink(env.CDN_PROPERTIES, imageName, 'property.delete')
        }
      }

      await Booking.deleteMany({ property: property._id })
    } else {
      res.sendStatus(204)
      return
    }
    res.sendStatus(200)
  } catch (err) {
    logger.error(`[property.delete] ${i18n.t('ERROR')} ${id}`, err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Upload a Property image to temp folder.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const uploadImage = async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      throw new Error('[property.uploadImage] req.file not found')
    }

    const ext = path.extname(req.file.originalname).toLowerCase()
    if (!env.allowedImageExtensions.includes(ext)) {
      res.status(400).send('Invalid property image file type')
      return
    }

    const baseName = path.basename(helper.getFilenameWithoutExtension(req.file.originalname))
    const filename = `${baseName}_${nanoid()}_${Date.now()}${ext}`
    const filepath = fileHelper.resolveSafeFilePath(env.CDN_TEMP_PROPERTIES, filename)
    if (!filepath) {
      logger.warn(`[property.uploadImage] Invalid property image filename: ${filename}`)
      res.status(400).send('Invalid property image filename')
      return
    }

    await asyncFs.writeFile(filepath, req.file.buffer)
    res.json(filename)
  } catch (err) {
    logger.error(i18n.t('ERROR'), err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Delete a temp Property image.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const deleteTempImage = async (req: Request, res: Response) => {
  const { fileName } = req.params as { fileName: string }

  try {
    const targetPath = fileHelper.resolveSafeFilePath(env.CDN_TEMP_PROPERTIES, fileName)

    if (!targetPath) {
      logger.warn(`[property.deleteTempImage] Directory traversal attempt: ${fileName}`)
      res.status(403).send('Forbidden')
      return
    }

    if (await helper.pathExists(targetPath)) {
      await asyncFs.unlink(targetPath)
    }

    res.sendStatus(200)
  } catch (err) {
    logger.error(i18n.t('ERROR'), err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Delete a Property image.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const deleteImage = async (req: Request, res: Response) => {
  try {
    const { property: propertyId, image: imageFileName } = req.params as { property: string, image: string }

    const property = await Property.findById(propertyId)

    if (property) {
      // begin of security check
      const sessionUserId = req.user?._id
      const sessionUser = await User.findById(sessionUserId)
      if (!sessionUser || (sessionUser.type === movininTypes.UserType.Agency && property.agency?.toString() !== sessionUserId)) {
        logger.error(`[property.deleteImage] Unauthorized attempt to delete image of property ${property._id} by user ${sessionUserId}`)
        res.status(403).send('Forbidden: You cannot delete this property image')
        return
      }
      // end of security check

      if (property.images) {
        const index = property.images.findIndex((i) => i === imageFileName)

        if (index > -1) {
          await fileHelper.safeUnlink(env.CDN_PROPERTIES, imageFileName, 'property.deleteImage')
          property.images.splice(index, 1)
          await property.save()
          res.sendStatus(200)
          return
        }
      }

      res.sendStatus(204)
      return
    }

    res.sendStatus(204)
  } catch (err) {
    logger.error(i18n.t('ERROR'), err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Get a Property by ID.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const getProperty = async (req: Request, res: Response) => {
  const { id, language } = req.params

  try {
    const property = await Property.findById(id)
      .populate<{ agency: env.UserInfo }>('agency')
      .populate<{ location: env.LocationInfo }>({
        path: 'location',
        populate: {
          path: 'values',
          model: 'LocationValue',
        },
      })
      .lean()

    if (property) {
      const {
        _id,
        fullName,
        avatar,
        payLater,
      } = property.agency
      property.agency = {
        _id,
        fullName,
        avatar,
        payLater,
      }

      property.location.name = property.location.values.filter((value) => value.language === language)[0].value

      res.json(property)
      return
    }

    logger.error('[property.getProperty] Property not found:', id)
    res.sendStatus(204)
  } catch (err) {
    logger.error(`[property.getProperty] ${i18n.t('ERROR')} ${id}`, err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Get Properties.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const getProperties = async (req: Request, res: Response) => {
  try {
    const { body }: { body: movininTypes.GetPropertiesPayload } = req
    const page = Number.parseInt(req.params.page as string, 10)
    const size = Number.parseInt(req.params.size as string, 10)
    const agencies = body.agencies.map((id) => new mongoose.Types.ObjectId(id))
    const keyword = escapeStringRegexp(String(req.query.s || ''))
    const types = body.types || []
    const rentalTerms = body.rentalTerms || []
    const { availability } = body
    const options = 'i'
    // const language = body.language || env.DEFAULT_LANGUAGE

    const $match: mongoose.QueryFilter<movininTypes.Property> = {
      $and: [
        { agency: { $in: agencies } },
        { type: { $in: types } },
        { rentalTerm: { $in: rentalTerms } },
      ],
    }

    if (availability) {
      if (availability.length === 1 && availability[0] === movininTypes.Availablity.Available) {
        $match.$and!.push({ available: true })
      } else if (availability.length === 1 && availability[0] === movininTypes.Availablity.Unavailable) {
        $match.$and!.push({ available: false })
      } else if (availability.length === 0) {
        res.json([{ resultData: [], pageInfo: [] }])
        return
      }
    }

    const data = await Property.aggregate(
      [
        { $match },
        {
          $lookup: {
            from: 'User',
            let: { userId: '$agency' },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ['$_id', '$$userId'] },
                },
              },
            ],
            as: 'agency',
          },
        },
        { $unwind: { path: '$agency', preserveNullAndEmptyArrays: false } },
        // {
        //   $lookup: {
        //     from: 'Location',
        //     let: { locationId: '$location' },
        //     pipeline: [
        //       {
        //         $match: {
        //           $expr: { $eq: ['$_id', '$$locationId'] },
        //         },
        //       },
        //       {
        //         $lookup: {
        //           from: 'LocationValue',
        //           let: { values: '$values' },
        //           pipeline: [
        //             {
        //               $match: {
        //                 $and: [
        //                   { $expr: { $in: ['$_id', '$$values'] } },
        //                   { $expr: { $eq: ['$language', language] } },
        //                 ],
        //               },
        //             },
        //           ],
        //           as: 'value',
        //         },
        //       },
        //       { $unwind: { path: '$value', preserveNullAndEmptyArrays: false } },
        //       {
        //         $addFields: { name: '$value.value' },
        //       },
        //     ],
        //     as: 'location',
        //   },
        // },
        // { $unwind: { path: '$location', preserveNullAndEmptyArrays: false } },
        // {
        //   $match: {
        //     $or: [
        //       { name: { $regex: keyword, $options: options } },
        //       { 'location.name': { $regex: keyword, $options: options } },
        //     ],
        //   },
        // },
        {
          $match: {
            name: { $regex: keyword, $options: options },
          },
        },
        {
          $facet: {
            resultData: [{ $sort: { updatedAt: -1, _id: 1 } }, { $skip: (page - 1) * size }, { $limit: size }],
            pageInfo: [
              {
                $count: 'totalRecords',
              },
            ],
          },
        },
      ],
      { collation: { locale: env.DEFAULT_LANGUAGE, strength: 2 } },
    )

    for (const property of data[0].resultData) {
      const { _id, fullName, avatar } = property.agency
      property.agency = { _id, fullName, avatar }
    }

    res.json(data)
  } catch (err) {
    logger.error(`[property.getProperties] ${i18n.t('ERROR')} ${req.query.s}`, err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Get Properties by Agency and Location.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const getBookingProperties = async (req: Request, res: Response) => {
  try {
    const { body }: { body: movininTypes.GetBookingPropertiesPayload } = req
    const agency = new mongoose.Types.ObjectId(body.agency)
    const location = new mongoose.Types.ObjectId(body.location)
    const keyword = escapeStringRegexp(String(req.query.s || ''))
    const options = 'i'
    const page = Number.parseInt(req.params.page as string, 10)
    const size = Number.parseInt(req.params.size as string, 10)

    const properties = await Property.aggregate(
      [
        {
          $match: {
            $and: [
              { agency: { $eq: agency } },
              { location },
              { name: { $regex: keyword, $options: options } }],
          },
        },
        { $sort: { name: 1, _id: 1 } },
        { $skip: (page - 1) * size },
        { $limit: size },
      ],
      { collation: { locale: env.DEFAULT_LANGUAGE, strength: 2 } },
    )

    res.json(properties)
  } catch (err) {
    logger.error(`[property.getBookingProperties] ${i18n.t('ERROR')} ${req.query.s}`, err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}

/**
 * Get Properties available for rental.
 *
 * @export
 * @async
 * @param {Request} req
 * @param {Response} res
 * @returns {unknown}
 */
export const getFrontendProperties = async (req: Request, res: Response) => {
  try {
    const { body }: { body: movininTypes.GetPropertiesPayload } = req
    const page = Number.parseInt(req.params.page as string, 10)
    const size = Number.parseInt(req.params.size as string, 10)
    const agencies = body.agencies.map((id) => new mongoose.Types.ObjectId(id))
    const location = new mongoose.Types.ObjectId(body.location)
    const types = body.types || []
    const rentalTerms = body.rentalTerms || []
    const { from, to } = body

    if (!from) {
      throw new Error('from date is required')
    }

    if (!to) {
      throw new Error('to date is required')
    }

    // Include location and child locations are included in search results
    const locIds = await Location.find({
      $or: [
        { _id: location },
        { parentLocation: location },
      ],
    }).select('_id').lean()

    const locationIds = locIds.map((loc) => loc._id)

    const $match: mongoose.QueryFilter<movininTypes.Property> = {
      $and: [
        { agency: { $in: agencies } },
        // { location },
        { location: { $in: locationIds } },
        { type: { $in: types } },
        { rentalTerm: { $in: rentalTerms } },
        { available: true },
        { hidden: false },
      ],
    }

    const now = new Date()
    const daysInMonth = movininHelper.daysInMonth(now.getMonth() + 1, now.getFullYear())
    const daysInYear = movininHelper.daysInYear(now.getFullYear())

    let $addFields: any = {
      dailyPrice: {
        $switch: {
          branches: [
            { case: { $eq: ['$rentalTerm', movininTypes.RentalTerm.Monthly] }, then: { $divide: [{ $ifNull: ['$price', 0] }, daysInMonth] } },
            { case: { $eq: ['$rentalTerm', movininTypes.RentalTerm.Weekly] }, then: { $divide: [{ $ifNull: ['$price', 0] }, 7] } },
            { case: { $eq: ['$rentalTerm', movininTypes.RentalTerm.Daily] }, then: { $ifNull: ['$price', 0] } },
            { case: { $eq: ['$rentalTerm', movininTypes.RentalTerm.Yearly] }, then: { $divide: [{ $ifNull: ['$price', 0] }, daysInYear] } },
          ],
          default: { $ifNull: ['$price', 0] },
        },
      },
    }

    let $sort: Record<string, 1 | -1> = { name: 1, _id: 1 }

    if (body.sortBy === movininTypes.PropertySortType.PriceAsc) {
      $sort = { dailyPrice: 1, name: 1, _id: 1 }
    } else if (body.sortBy === movininTypes.PropertySortType.PriceDesc) {
      $sort = { dailyPrice: -1, name: 1, _id: 1 }
    } else if (body.sortBy === movininTypes.PropertySortType.Default) {
      $sort = { name: 1, _id: 1 }
    }

    const data = await Property.aggregate(
      [
        { $match },
        {
          $lookup: {
            from: 'User',
            let: { userId: '$agency' },
            pipeline: [
              {
                $match: {
                  // $expr: { $eq: ['$_id', '$$userId'] },
                  $and: [{ $expr: { $eq: ['$_id', '$$userId'] } }, { blacklisted: false }]
                },
              },
            ],
            as: 'agency',
          },
        },
        { $unwind: { path: '$agency', preserveNullAndEmptyArrays: false } },

        // begining of booking overlap check -----------------------------------
        // if property.blockOnPay is true and (from, to) overlaps with paid, confirmed or deposit bookings of the property the property will
        // not be included in search results
        // ----------------------------------------------------------------------
        {
          $lookup: {
            from: 'Booking',
            let: { propertyId: '$_id' },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ['$property', '$$propertyId'] },
                      {
                        // Match only bookings that overlap with the requested rental period
                        // (i.e., NOT completely before or after the requested time range)
                        $not: [
                          {
                            $or: [
                              // Booking ends before the requested rental period starts → no overlap
                              { $lte: ['$to', new Date(from)] },
                              // Booking starts after the requested rental period ends → no overlap
                              { $gte: ['$from', new Date(to)] }
                            ]
                          }
                        ]
                      },
                      {
                        // include Paid, Reserved and Deposit bookings
                        $in: ['$status', [
                          movininTypes.BookingStatus.Paid,
                          movininTypes.BookingStatus.Reserved,
                          movininTypes.BookingStatus.Deposit,
                        ]]
                      },
                    ]
                  }
                }
              }
            ],
            as: 'overlappingBookings'
          }
        },
        {
          $match: {
            $expr: {
              $or: [
                { $eq: [{ $ifNull: ['$blockOnPay', false] }, false] },
                { $eq: [{ $size: '$overlappingBookings' }, 0] }
              ]
            }
          }
        },
        // end of booking overlap check -----------------------------------

        // {
        //   $lookup: {
        //     from: 'Location',
        //     let: { location: '$location' },
        //     pipeline: [
        //       {
        //         $match: {
        //           $expr: { $eq: ['$_id', '$$location'] },
        //         },
        //       },
        //     ],
        //     as: 'location',
        //   },
        // },
        {
          $addFields,
        },
        {
          $facet: {
            resultData: [{ $sort }, { $skip: (page - 1) * size }, { $limit: size }],
            pageInfo: [
              {
                $count: 'totalRecords',
              },
            ],
          },
        },
      ],
      { collation: { locale: env.DEFAULT_LANGUAGE, strength: 2 } },
    )

    for (const property of data[0].resultData) {
      const { _id, fullName, avatar } = property.agency
      property.agency = { _id, fullName, avatar }
    }

    res.json(data)
  } catch (err) {
    logger.error(`[property.getFrontendProperties] ${i18n.t('ERROR')} ${req.query.s}`, err)
    res.status(400).send(i18n.t('ERROR') + err)
  }
}
