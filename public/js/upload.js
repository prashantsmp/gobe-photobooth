// Sends the finished photo to the download server and returns the guest's link.

const ONE_SECOND_MS = 1000;

async function send(config, photo) {
  const abort = new AbortController(); // AbortSignal.timeout() is missing in Chromium 91
  const timer = setTimeout(function () { abort.abort(); }, config.uploadTimeoutSeconds * ONE_SECOND_MS);
  try {
    const response = await fetch(config.uploadUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: photo,
      signal: abort.signal
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const url = (await response.json()).url;
    if (new URL(url).origin !== new URL(config.uploadUrl).origin) throw new Error('unexpected link in the answer');
    return url;
  } finally {
    clearTimeout(timer);
  }
}

// isCurrent says whether the guest is still waiting: no point retrying for someone who left.
export async function uploadPhoto(config, photo, isCurrent) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await send(config, photo);
    } catch (err) {
      console.warn('[upload] try ' + attempt + ' of ' + config.uploadTries + ' failed:', err.message);
      if (attempt >= config.uploadTries || !isCurrent()) throw err;
      await new Promise(function (resolve) { setTimeout(resolve, config.uploadRetrySeconds * ONE_SECOND_MS); });
    }
  }
}
