import { useEffect, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';

/** The stored file's record and an object URL for showing it. */
export function useFile(fileId?: string) {
  const file = useLiveQuery(() => (fileId ? db.files.get(fileId) : undefined), [fileId]);
  const url = useMemo(() => (file && !file.deletedAt ? URL.createObjectURL(new Blob([file.data], { type: file.mime })) : null), [file]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return { file, url, loading: !!fileId && file === undefined };
}

/** Icons and covers can point at a stored image: "file:<id>". */
export const fileRef = (v: string | undefined): string | undefined => (v?.startsWith('file:') ? v.slice(5) : undefined);
