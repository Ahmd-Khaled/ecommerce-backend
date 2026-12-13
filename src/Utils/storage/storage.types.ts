// Modules that can own uploaded images.
export type StorageModule = 'users' | 'products' | 'categories' | 'banners';
// Metadata saved alongside each processed image.
export interface StoredFile {
  // The storage key locates the file on disk and the URL identifies it in database records.
  key: string;
  url: string;
  // Track the owning record separately from the account that uploaded the image.
  module: StorageModule;
  ownerId: string;
  uploadedBy: string;
  field: string;
  // Record the encoded byte count and final dimensions in pixels.
  size: number;
  width: number;
  height: number;
  mime: 'image/webp';
  createdAt: string;
}
// Operations required from a storage provider.
export interface FileStorage {
  // Create a temporary directory and return its relative path.
  stage(): Promise<string>;
  // Save the processed file and its metadata at the final destination.
  finalize(source: string, file: StoredFile): Promise<void>;
  // Load the metadata associated with an image key.
  readMetadata(key: string): Promise<StoredFile>;
  // Delete both the image and its metadata.
  remove(key: string): Promise<void>;
}
// Map a multipart field to its destination folder and upload limits.
export interface UploadField {
  name: string;
  folder: string;
  // Limit the file count per field and the byte count per file.
  maxCount: number;
  maxBytes: number;
  // Use an array of URLs even when only one file is uploaded.
  multiple?: boolean;
}
// Define the upload destination and multipart conversion rules for a route.
export interface UploadPolicy {
  module: StorageModule;
  // Name of the route parameter identifying an existing owner, when applicable.
  param?: string;
  fields: UploadField[];
  // List the text fields to convert into numbers, booleans, or JSON values.
  numbers?: string[];
  booleans?: string[];
  json?: string[];
  // Allow the literal 'null' to clear these fields.
  nullable?: string[];
}
