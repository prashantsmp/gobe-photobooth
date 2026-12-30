// The page a guest sees after scanning the QR code. It fetches the photo itself, because a new photo
// can take up to a minute to reach every Cloudflare location.
const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Your photo</title>
<style>
  body { margin: 0; padding: 24px 16px 40px; background: #faf9f7; color: #23221f; text-align: center;
         font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
  h1 { margin: 0 0 16px; font-size: 24px; }
  #photo { display: block; margin: 0 auto; max-width: 100%; max-height: 68vh; border: 1px solid #d9d6cf; }
  #save { display: block; box-sizing: border-box; width: 100%; max-width: 420px; margin: 20px auto 12px;
          padding: 18px; border: 0; border-radius: 32px; background: #0f4024; color: #fff;
          font-family: inherit; font-size: 20px; font-weight: 700; }
  p { margin: 12px auto; max-width: 420px; font-size: 16px; line-height: 1.45; color: #6b6862; }
  [hidden] { display: none !important; }
</style>
</head>
<body>
<h1>Your photo</h1>
<p id="status" role="status">Getting your photo ready…</p>
<img id="photo" alt="Your photobooth photo" hidden>
<button id="save" type="button" hidden>Save photo</button>
<p>Photos are deleted __HOURS__ hours after they are taken.</p>
<script>
  var RETRY_MS = 4000;
  var GIVE_UP_MS = 90000;
  var started = Date.now();
  var byId = function (id) { return document.getElementById(id); };

  function show(blob) {
    var file = new File([blob], 'photobooth.jpg', { type: 'image/jpeg' });
    var url = URL.createObjectURL(blob);
    byId('photo').src = url;
    byId('photo').hidden = byId('save').hidden = false;
    byId('status').hidden = true;
    byId('save').onclick = function () {
      // On iPhone a download goes to Files; the share sheet has "Save Image", which goes to Photos.
      var isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
      if (isApple && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file] }).catch(function () {}); // the guest closed the sheet
        return;
      }
      var link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
    };
  }

  function load() {
    fetch(location.pathname.replace('/p/', '/photo/'), { cache: 'no-store' }).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.blob();
    }).then(show).catch(function () {
      if (Date.now() - started < GIVE_UP_MS) {
        setTimeout(load, RETRY_MS);
        return;
      }
      byId('status').textContent = 'We could not find this photo. It may have been deleted already.';
    });
  }
  load();
</script>
</body>
</html>`;

export function photoPage(retentionHours) {
  return new Response(HTML.replace('__HOURS__', String(retentionHours)), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; img-src blob:; connect-src 'self'; " +
        "style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      'Cache-Control': 'no-store'
    }
  });
}
