import type { ImagePickerAsset } from 'expo-image-picker';

const types: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};
export function proofPhotoInput(asset: ImagePickerAsset) {
  const mime = (asset.file?.type || asset.mimeType || '').toLowerCase();
  const type = types[mime]
    ? mime
    : !mime
      ? (
          {
            jpg: 'image/jpeg',
            jpeg: 'image/jpeg',
            png: 'image/png',
            webp: 'image/webp',
            heic: 'image/heic',
          } as Record<string, string>
        )[(asset.fileName ?? asset.uri).split('.').at(-1)?.toLowerCase() ?? '']
      : undefined;
  const size = asset.file?.size ?? asset.fileSize;
  if (!type || !types[type])
    throw new Error('Choose a JPG, PNG, WebP, or HEIC proof photo.');
  if (!size || size > 5 * 1024 * 1024)
    throw new Error(
      'Choose a proof photo up to 5 MB. Its file size must be available.',
    );
  if (!asset.width || !asset.height)
    throw new Error('This proof photo could not be opened.');
  return { type, name: `proof.${types[type]}` };
}
export function proofForm(asset: ImagePickerAsset) {
  const { type, name } = proofPhotoInput(asset);
  const body = new FormData();
  if (asset.file) body.append('photo', asset.file, name);
  else body.append('photo', { uri: asset.uri, type, name } as unknown as Blob);
  return body;
}
