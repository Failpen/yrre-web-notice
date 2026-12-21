self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', function (e) {
  var u;
  try { u = new URL(e.request.url); } catch (err) { return; }
  if (u.origin === self.location.origin && u.pathname === '/__yrredl__') {
    e.respondWith(handleDownload(u));
  }
});

function handleDownload(u) {
  var id = u.searchParams.get('id') || '';
  var name = u.searchParams.get('name') || 'download.zip';
  var p = u.searchParams.get('p') || '';
  if (!p) return new Response('bad request', { status: 400 });
  return fetch(p, { mode: 'cors', cache: 'no-store' }).then(function (res) {
    if (!res.ok || !res.body || !res.body.getReader) {
      return new Response('upstream error', { status: 502 });
    }
    var total = Number(res.headers.get('content-length')) || 0;
    var wm = '\nYRRE-DL-ID:' + id + '\n';
    var wmBytes = new TextEncoder().encode(wm);
    var TAIL = 70000;
    var reader = res.body.getReader();
    var hold = new Uint8Array(0);

    var stream = new ReadableStream({
      pull: function (controller) {
        return reader.read().then(function (r) {
          if (r.done) {
            var idx = -1;
            for (var i = hold.length - 22; i >= 0; i--) {
              if (hold[i] === 0x50 && hold[i + 1] === 0x4b && hold[i + 2] === 0x05 && hold[i + 3] === 0x06) { idx = i; break; }
            }
            if (idx >= 0) {
              var oldLen = hold[idx + 20] | (hold[idx + 21] << 8);
              var newLen = oldLen + wmBytes.length;
              if (newLen > 65535) newLen = 65535;
              hold[idx + 20] = newLen & 255;
              hold[idx + 21] = (newLen >> 8) & 255;
              controller.enqueue(hold);
              controller.enqueue(wmBytes);
            } else {
              controller.enqueue(hold);
            }
            controller.close();
            return;
          }
          var chunk = r.value;
          var merged;
          if (hold.length > 0) {
            merged = new Uint8Array(hold.length + chunk.length);
            merged.set(hold, 0);
            merged.set(chunk, hold.length);
          } else {
            merged = chunk;
          }
          if (merged.length > TAIL) {
            var cut = merged.length - TAIL;
            controller.enqueue(merged.subarray(0, cut));
            hold = merged.slice(cut);
          } else {
            hold = merged;
          }
        }).catch(function (err) {
          controller.error(err);
        });
      }
    });

    var headers = {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="' + name.replace(/"/g, '') + '"',
      'Cache-Control': 'no-store'
    };
    if (total) headers['Content-Length'] = String(total + wmBytes.length);
    return new Response(stream, { status: 200, headers: headers });
  }).catch(function () {
    return new Response('proxy fetch failed', { status: 502 });
  });
}
