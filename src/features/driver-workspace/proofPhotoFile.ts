import type { ImagePickerAsset } from 'expo-image-picker';

export function proofPhotoFile(asset: ImagePickerAsset): Blob {
  if (!asset.file)
    throw new Error(
      'This proof photo is no longer available. Choose it again.',
    );
  return asset.file;
}
