// Use the shared policy type for all multipart upload routes.
import type { UploadPolicy } from './storage.types';
// Express file size limits in bytes using one mebibyte as the unit.
const MB = 1024 * 1024;
// Allow one banner image up to 5 MiB.
export const bannerUpload: UploadPolicy = {
  module: 'banners', param: 'bannerId',
  fields: [{ name: 'image', folder: 'image', maxCount: 1, maxBytes: 5 * MB }],
  // Parse ordering and visibility, and allow the schedule and link to be cleared.
  numbers: ['sortOrder'], booleans: ['isActive'], nullable: ['startsAt', 'endsAt', 'linkUrl'],
};
// Allow one avatar up to 2 MiB for the authenticated user.
export const avatarUpload: UploadPolicy = {
  module: 'users',
  fields: [{ name: 'avatar', folder: 'avatar', maxCount: 1, maxBytes: 2 * MB }],
  // Parse the address as JSON and allow phone and gender to be cleared.
  json: ['address'],
  nullable: ['phone', 'gender'],
};
// Configure gallery uploads and product form conversions.
export const productUpload: UploadPolicy = {
  module: 'products',
  param: 'productId',
  // Accept up to ten images of 5 MiB each and return their URLs as an array.
  fields: [
    {
      name: 'images',
      folder: 'images',
      maxCount: 10,
      maxBytes: 5 * MB,
      multiple: true,
    },
  ],
  // Convert prices, stock, and visibility. Parse a text gallery as JSON and allow clearing the comparison price.
  numbers: ['price', 'compareAtPrice', 'stock'],
  booleans: ['isActive'],
  json: ['images'],
  nullable: ['compareAtPrice'],
};
// Allow one category image up to 5 MiB.
export const categoryUpload: UploadPolicy = {
  module: 'categories',
  param: 'categoryId',
  fields: [{ name: 'image', folder: 'image', maxCount: 1, maxBytes: 5 * MB }],
  // Parse ordering and visibility, and allow the category to become a root by clearing its parent.
  numbers: ['sortOrder'],
  booleans: ['isActive'],
  nullable: ['parent'],
};
