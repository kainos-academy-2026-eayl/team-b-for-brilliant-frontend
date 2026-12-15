import type { Product, ProductWithPrice } from '../models/product'
import {
  ProductResponseSchema,
  ProductsResponseSchema,
} from '../schemas/product'
import { mapWithConcurrency } from '../utils/concurrency'
import { toProxiedImageUrl } from './images'
import { getCurrentPrice } from './productPrices'

export const DEFAULT_API_BASE_URL = 'http://localhost:3001'
export const DEFAULT_PRICE_FETCH_CONCURRENCY = 5

export interface ProductFilters {
  q?: string
  category?: string
}

export function getApiBaseUrl(): string {
  return process.env.API_BASE_URL || DEFAULT_API_BASE_URL
}

export function getPriceFetchConcurrency(): number {
  const raw = process.env.PRICE_FETCH_CONCURRENCY
  if (!raw) {
    return DEFAULT_PRICE_FETCH_CONCURRENCY
  }

  const value = Number(raw)
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`Invalid PRICE_FETCH_CONCURRENCY: ${raw}`)
  }
  return value
}

function withProxiedImages(product: Product, baseUrl: string): Product {
  return {
    ...product,
    productImages: product.productImages
      .flatMap((image) => {
        const imageUrl = toProxiedImageUrl(image.imageUrl, baseUrl)
        return imageUrl === null ? [] : [{ ...image, imageUrl }]
      })
      .sort((productA, productB) => productA.imageOrder - productB.imageOrder),
  }
}

async function withCurrentPrice(
  product: Product,
  baseUrl: string,
  fetchFn: typeof fetch,
): Promise<ProductWithPrice> {
  try {
    const currentPrice = await getCurrentPrice(
      product.productID,
      baseUrl,
      fetchFn,
    )
    return { ...product, currentPrice }
  } catch (error) {
    console.error(error)
    return { ...product, currentPrice: null }
  }
}

export async function getProductWithPrice(
  productID: string,
  baseUrl: string = getApiBaseUrl(),
  fetchFn: typeof fetch = fetch,
  adminToken?: string,
): Promise<ProductWithPrice | null> {
  const response = await fetchFn(
    new URL(
      `${adminToken ? '/admin/products' : '/products'}/${encodeURIComponent(productID)}`,
      baseUrl,
    ),
    {
      headers: {
        Accept: 'application/json',
        ...(adminToken && { Authorization: `Bearer ${adminToken}` }),
      },
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    },
  )

  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch product: HTTP ${response.status}`)
  }

  const result = ProductResponseSchema.safeParse(await response.json())
  if (!result.success) {
    throw new Error('Product response from backend did not match schema')
  }
  if (
    result.data.product.deletedAt !== null ||
    (!adminToken && (!result.data.product.visible || result.data.product.draft))
  ) {
    return null
  }

  return withCurrentPrice(
    withProxiedImages(result.data.product, baseUrl),
    baseUrl,
    fetchFn,
  )
}

export async function getProducts(
  baseUrl: string = getApiBaseUrl(),
  fetchFn: typeof fetch = fetch,
  filters: ProductFilters = {},
  adminToken?: string,
): Promise<Product[]> {
  // The backend owns matching; URLSearchParams safely encodes user-entered text.
  const url = new URL(adminToken ? '/admin/products' : '/products', baseUrl)
  if (filters.q) url.searchParams.set('q', filters.q)
  if (filters.category) url.searchParams.set('category', filters.category)
  const response = await fetchFn(url, {
    headers: {
      Accept: 'application/json',
      ...(adminToken && { Authorization: `Bearer ${adminToken}` }),
    },
    signal: AbortSignal.timeout(5000),
    cache: 'no-store',
  })

  if (!response.ok) {
    throw new Error(`Failed to fetch products: HTTP ${response.status}`)
  }

  // Validate the raw JSON so the rest of the code can rely on the ProductsResponse model.
  const result = ProductsResponseSchema.safeParse(await response.json())

  if (!result.success) {
    throw new Error('Products response from backend did not match schema')
  }

  // Image URLs are rewritten to frontend paths so the browser never contacts the backend directly.
  return result.data.products
    .filter(
      (product) =>
        product.deletedAt === null &&
        (Boolean(adminToken) || (product.visible && !product.draft)),
    )
    .map((product) => withProxiedImages(product, baseUrl))
}

export async function getProductsWithPrices(
  baseUrl: string = getApiBaseUrl(),
  fetchFn: typeof fetch = fetch,
  concurrency: number = getPriceFetchConcurrency(),
  filters: ProductFilters = {},
  adminToken?: string,
): Promise<ProductWithPrice[]> {
  // Attach prices only to the products returned by the backend search.
  const products = await getProducts(baseUrl, fetchFn, filters, adminToken)

  return mapWithConcurrency(products, concurrency, (product) =>
    withCurrentPrice(product, baseUrl, fetchFn),
  )
}

export async function getProductsByName(
  baseUrl: string = getApiBaseUrl(),
  fetchFn: typeof fetch = fetch,
  name: string,
): Promise<Product[]> {
  return getProducts(baseUrl, fetchFn, { q: name.trim() })
}
