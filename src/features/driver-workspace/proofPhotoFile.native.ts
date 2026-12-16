import { File } from 'expo-file-system';
import type { ImagePickerAsset } from 'expo-image-picker';

export function proofPhotoFile(asset: ImagePickerAsset): Blob {
  // Expo fetch reads File.bytes(); a legacy { uri, type, name } part is unsupported.
  const file = new File(asset.uri);
  if (!file.exists || !file.size)
    throw new Error(
      'This proof photo is no longer available. Choose it again.',
    );
  if (file.size > 5 * 1024 * 1024)
    throw new Error('Choose a proof photo up to 5 MB.');
  return file;
}
