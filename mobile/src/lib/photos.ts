import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import type { Photo } from './types';

/* Photos and screenshots go up as JPEG base64, shrunk until each is under
   ~375 KB of binary — the same budget as the web (six fit in one request,
   and the server rejects anything bigger). */
export const MAX_PHOTOS = 6;
const MAX_B64 = 500_000;

/** Re-encodes one image; null if it can't be read or won't shrink enough. */
export async function compressPhoto(uri: string, width?: number, height?: number): Promise<Photo | null> {
  for (const [side, quality] of [[1280, 0.8], [1024, 0.7], [800, 0.6]] as const) {
    try {
      const ctx = ImageManipulator.manipulate(uri);
      const landscape = width != null && height != null ? width >= height : true;
      const big = width != null && height != null ? Math.max(width, height) > side : true;
      if (big) ctx.resize(landscape ? { width: side, height: null } : { width: null, height: side });
      const image = await ctx.renderAsync();
      const out = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality, base64: true });
      if (out.base64 && out.base64.length <= MAX_B64) return { data: out.base64, type: 'image/jpeg', uri: out.uri };
    } catch {
      return null;
    }
  }
  return null;
}

/** Camera (one shot) or library (up to `room`), compressed. Returns the
 *  photos plus how many were skipped. Throws if permission is refused. */
export async function pickPhotos(source: 'camera' | 'library', room: number): Promise<{ photos: Photo[]; skipped: number }> {
  if (room <= 0) return { photos: [], skipped: 0 };
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Lowballer needs camera access to photograph the listing or the item. You can turn it on in Settings.');
    result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  } else {
    result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: room,
      quality: 1,
    });
  }
  if (result.canceled) return { photos: [], skipped: 0 };
  const picked = result.assets.slice(0, room);
  let skipped = result.assets.length - picked.length;
  const photos: Photo[] = [];
  for (const a of picked) {
    const p = await compressPhoto(a.uri, a.width, a.height);
    if (p) photos.push(p);
    else skipped++;
  }
  return { photos, skipped };
}

export const photoUri = (p: Photo) => p.uri ?? `data:${p.type};base64,${p.data}`;
