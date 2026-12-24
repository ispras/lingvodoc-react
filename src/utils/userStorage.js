// eslint-disable-next-line import/no-unresolved
import config from "config";

const UNITS = ["B", "KB", "MB", "GB", "TB"];

// Backend parses multipart uploads with cgi.FieldStorage, which opens a temporary file descriptor
// per uploaded file. Files are sent in small batches so a big folder upload does not exhaust
// the server's file descriptors / select() limit.
export const MAX_UPLOAD_BATCH_FILES = 20;
export const MAX_UPLOAD_BATCH_BYTES = 64 * 1024 * 1024;

export const splitUploadBatches = (
  files,
  maxFiles = MAX_UPLOAD_BATCH_FILES,
  maxBytes = MAX_UPLOAD_BATCH_BYTES
) => {
  const batches = [];
  let currentBatch = [];
  let currentBytes = 0;

  files.forEach(file => {
    const fileSize = file?.size || 0;

    if (
      currentBatch.length > 0 &&
      (currentBatch.length >= maxFiles || currentBytes + fileSize > maxBytes)
    ) {
      batches.push(currentBatch);
      currentBatch = [];
      currentBytes = 0;
    }

    currentBatch.push(file);
    currentBytes += fileSize;
  });

  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  return batches;
};

const storageDateFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

export const getStorageBaseName = name => name.split("/").pop() || name;

export const getUserStorageEntries = data =>
  (data?.user_storage || []).filter(entry => getStorageBaseName(entry.name) !== ".empty");

export const getGraphQLErrorMessage = error =>
  error?.graphQLErrors?.[0]?.message || error?.message || undefined;

export const getFileExtension = name => {
  const baseName = getStorageBaseName(name);
  const index = baseName.lastIndexOf(".");

  if (index <= 0 || index === baseName.length - 1) {
    return "";
  }

  return baseName.slice(index + 1).toLowerCase();
};

const AUDIO_EXTENSIONS = new Set([
  "aac",
  "flac",
  "m4a",
  "mp3",
  "oga",
  "ogg",
  "opus",
  "wav",
  "weba"
]);

const VIDEO_EXTENSIONS = new Set(["avi", "m4v", "mkv", "mov", "mp4", "ogv", "webm"]);

export const getMediaKind = name => {
  const extension = getFileExtension(name);

  if (AUDIO_EXTENSIONS.has(extension)) {
    return "audio";
  }

  if (VIDEO_EXTENSIONS.has(extension)) {
    return "video";
  }

  return null;
};

export const formatStorageSize = size => {
  if (size === null || size === undefined) {
    return "";
  }

  let value = Number(size);
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${unitIndex === 0 ? value : value.toFixed(1)} ${UNITS[unitIndex]}`;
};

const parseStorageDate = value => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  let date;

  if (typeof value === "number") {
    date = new Date(value < 1e12 ? value * 1000 : value);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    const hasTimeZone = /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed);
    date = new Date(hasTimeZone ? trimmed : `${trimmed}Z`);
  } else {
    date = new Date(value);
  }

  return Number.isNaN(date.getTime()) ? null : date;
};

export const formatStorageDate = value => {
  const date = parseStorageDate(value);
  return date ? storageDateFormatter.format(date) : "";
};

export const getUserStorageFileUrl = (name, { ownerLogin, inline = false, download = false } = {}) => {
  const query = [`name=${encodeURIComponent(name)}`];
  if (ownerLogin) {
    query.push(`login=${encodeURIComponent(ownerLogin)}`);
  }
  if (inline) {
    query.push("inline=1");
  }
  if (download) {
    query.push("download=1");
  }

  return `${config.apiUrl}/user_storage/download?${query.join("&")}`;
};

export const downloadUserStorageFile = async (
  name,
  { signal, fallbackErrorMessage = "Download failed", ownerLogin, mimeType = "application/octet-stream" } = {}
) => {
  const response = await fetch(getUserStorageFileUrl(name, { ownerLogin, download: true }), {
    credentials: "include",
    signal
  });

  if (!response.ok) {
    let message = fallbackErrorMessage;

    try {
      const errorData = await response.json();
      if (errorData?.error) {
        message = errorData.error;
      }
    } catch (e) {
      // Response is not JSON.
    }

    throw new Error(message);
  }

  const blob = await response.blob();
  const baseName = getStorageBaseName(name);

  return new File([blob], baseName, { type: mimeType });
};

export const buildUserStoragePublicLink = path => {
  if (!path) {
    return "";
  }

  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const base = `${window.location.origin}${config.apiUrl}`.replace(/\/+$/, "");
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
};

export const getUserStorageDownloadLink = url => `${url}${url.includes("?") ? "&" : "?"}download=1`;

export const copyTextToClipboard = async text => {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.writeText !== "function"
  ) {
    return false;
  }

  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    return false;
  }
};
