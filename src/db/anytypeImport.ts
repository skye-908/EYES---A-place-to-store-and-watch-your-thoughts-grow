// Read an Anytype export (zip, or its JSON files) and write it into a space.
import { convertAnytype, type Converted, type ZipEntry } from '../lib/anytype';
import type { PickedFile } from '../lib/platform';
import { importRecords, type MergeStats } from './backup';

/** The files of an export: unzipped when a zip was picked. */
export async function readExport(picked: PickedFile[]): Promise<ZipEntry[]> {
  const out: ZipEntry[] = [];
  for (const f of picked) {
    const bytes = new Uint8Array(f.data);
    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (isZip) {
      const { unzip } = await import('fflate');
      const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
        unzip(bytes, (err, res) => (err ? reject(new Error(`無法解壓縮 ${f.name}：${err.message}`)) : resolve(res))),
      );
      for (const [path, data] of Object.entries(files)) {
        // A zip inside the export (Anytype zips each space when several are exported).
        if (/\.zip$/i.test(path) && data[0] === 0x50 && data[1] === 0x4b) {
          out.push(...(await readExport([{ name: path, mime: 'application/zip', data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer }])));
        } else out.push({ path, data });
      }
    } else out.push({ path: f.name, data: bytes });
  }
  return out;
}

export async function prepareAnytypeImport(picked: PickedFile[]): Promise<Converted> {
  const entries = await readExport(picked);
  return convertAnytype(entries, { fallbackName: picked[0]?.name.replace(/\.zip$/i, '') });
}

export async function writeAnytypeImport(c: Converted): Promise<MergeStats> {
  return importRecords(
    { spaces: [c.space], types: c.types, relations: c.relations, objects: c.objects, widgets: c.widgets },
    c.files,
    (f) => f.data,
  );
}
