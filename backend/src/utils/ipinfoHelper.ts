import { Request } from 'express'
import axios from 'axios'
import * as env from '../config/env.config'
import * as logger from './logger'

const DEFAULT_COUNTRY = env.IPINFO_DEFAULT_COUNTRY

/**
 * Returns client IP/
 *
 * @param {Request} req
 * @returns {string}
 */
export const getClientIp = (req: Request): string => {
  const forwarded = req.headers['x-forwarded-for'] as string
  let ip = ''

  if (forwarded) {
    ip = forwarded.split(',')[0].trim() // First IP in the list (original client IP)
  } else {
    ip = req.socket.remoteAddress || '' // Fallback to remote address
  }

  // Normalize IPv6-mapped IPv4 addresses
  return ip.startsWith('::ffff:') ? ip.substring(7) : ip
}

/**
 * Look up the country of an IP address with ipinfo.io.
 *
 * @async
 * @param {string} ip
 * @returns {Promise<string | undefined>}
 */
const getIpInfoCountry = async (ip: string): Promise<string | undefined> => {
  let ipinfoURI = `https://ipinfo.io/${ip}/json`
  if (env.IPINFO_API_KEY && env.IPINFO_API_KEY !== 'IPINFO_API_KEY') {
    ipinfoURI = `https://ipinfo.io/${ip}/json?token=${env.IPINFO_API_KEY}`
  }
  const response = await axios.get(ipinfoURI)
  return response.data.country
}

/**
 * Look up the country of an IP address with internetdata.io.
 *
 * @async
 * @param {string} ip
 * @returns {Promise<string | undefined>}
 */
const getInternetDataCountry = async (ip: string): Promise<string | undefined> => {
  const headers = env.INTERNETDATA_API_KEY ? { Authorization: `Bearer ${env.INTERNETDATA_API_KEY}` } : {}
  const response = await axios.get(`https://api.internetdata.io/${ip}`, { headers })
  return response.data.location?.country
}

/**
 * Look up the country of an IP address with IP2Location.io.
 *
 * @async
 * @param {string} ip
 * @returns {Promise<string | undefined>}
 */
const getIP2LocationCountry = async (ip: string): Promise<string | undefined> => {
  const headers: Record<string, string> = env.IP2LOCATION_API_KEY ? { Authorization: `Bearer ${env.IP2LOCATION_API_KEY}` } : {}
  const response = await axios.get('https://api.ip2location.io/', { params: { ip }, headers })
  // A reserved or private address answers 200 with a null country_code
  return response.data.country_code || undefined
}

/**
 * Return ISO 2 country code from IP.
 *
 * @async
 * @param {string} ip
 * @returns {Promise<string>}
 */
export const getCountryCode = async (ip: string): Promise<string> => {
  try {
    let country: string | undefined
    if (env.IP_GEOLOCATION_PROVIDER === 'ip2location') {
      country = await getIP2LocationCountry(ip)
    } else {
      country = env.IP_GEOLOCATION_PROVIDER === 'internetdata'
        ? await getInternetDataCountry(ip)
        : await getIpInfoCountry(ip)
    }
    return (country || DEFAULT_COUNTRY).toUpperCase()
  } catch (error) {
    logger.error('Error fetching country code:', error)
    return DEFAULT_COUNTRY
  }
}
