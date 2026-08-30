/**
 * Shared MIME / size / path helpers for Armory, DM, and task attachments.
 * Plain module (not 'use server') so client components can import values.
 *
 * Must match allowed_mime_types / file_size_limit on:
 *   armory_assets, message_attachments, task_attachments
 * (migrations 20260808120000 and 20260830053747).
 */

export const ATTACHMENT_MAX_BYTES = 26214400; // 25 MiB

export const ATTACHMENT_ALLOWED_MIME: readonly string[] = [
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/csv',
  'application/zip', 'application/x-zip-compressed',
];

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  zip: 'application/zip',
};

export const ATTACHMENT_MIME_REJECT =
  'That file type is not allowed. Upload a PDF, Office document, CSV, ZIP, or common image (PNG, JPEG, WebP, GIF).';

export const ATTACHMENT_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.png,.jpg,.jpeg,.webp,.gif,application/pdf,image/png,image/jpeg,image/webp,image/gif,text/plain,text/csv,application/zip';

export const ATTACHMENT_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif';

export function resolveAttachmentMime(file: File, declaredMime = ''): string {
  const fromFile = file.type.trim().toLowerCase();
  const fromClient = declaredMime.trim().toLowerCase();
  if (fromFile) return fromFile;
  if (fromClient) return fromClient;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return EXT_TO_MIME[ext] ?? '';
}

export function validateAttachmentFile(file: File): { mime: string } | { error: string } {
  if (file.size <= 0) return { error: 'The file is empty.' };
  if (file.size > ATTACHMENT_MAX_BYTES) return { error: 'File exceeds the 25 MB limit.' };
  const mime = resolveAttachmentMime(file);
  if (!mime || !ATTACHMENT_ALLOWED_MIME.includes(mime)) {
    return { error: ATTACHMENT_MIME_REJECT };
  }
  return { mime };
}

export function sanitizeStorageFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_{2,}/g, '_').slice(-120) || 'asset';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Path contract: <auth.uid()>/<parent-uuid>/<timestamp>-<filename>
 * Rejects URLs, traversal, and caller-supplied folders that are not the
 * session user / expected parent.
 */
export function isOwnedScopedPath(userId: string, parentId: string, path: string): boolean {
  if (!path || path.includes('..') || path.includes('\\')) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//') || path.startsWith('/')) return false;
  const parts = path.split('/');
  if (parts.length < 3) return false;
  if (parts.some(p => p.length === 0)) return false;
  if (parts[0] !== userId || parts[1] !== parentId) return false;
  if (!UUID_RE.test(parts[0]) || !UUID_RE.test(parts[1])) return false;
  return true;
}

export function buildOwnedScopedPath(userId: string, parentId: string, fileName: string): string {
  return `${userId}/${parentId}/${Date.now()}-${sanitizeStorageFileName(fileName)}`;
}

export function filenameFromStoragePath(path: string): string {
  const last = path.split('/').pop() ?? path;
  return last.replace(/^\d+-/, '') || last;
}

export function isImageAttachment(pathOrUrl: string): boolean {
  const base = pathOrUrl.split('?')[0].toLowerCase();
  return /\.(png|jpe?g|webp|gif)$/.test(base);
}
