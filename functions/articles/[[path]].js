/**
 * Cloudflare Pages Function: /articles/[[path]] (HERO — https://paradise-hero.com)
 * Permanently returns HTTP 410 Gone + X-Robots-Tag: noindex, nofollow for all ~80 retired welfare/legacy /articles/* URLs.
 * Strictly avoids soft-404 redirects to the trot radio homepage so Googlebot cleanly deindexes retired paths.
 */
export async function onRequest(context) {
  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>종료된 안내 페이지 (410 Gone) | 김쌤의영웅라디오</title>
  <style>
    body { margin:0; font-family:'Malgun Gothic',sans-serif; background:#0E2820; color:#FAF7F2; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
    main { max-width:560px; background:#14382D; border:2px solid #C5A059; border-radius:18px; padding:28px; text-align:center; line-height:1.7; }
    h1 { font-size:24px; color:#FDE68A; margin:0 0 12px; }
    p { font-size:19px; margin:0 0 22px; color:#E2F4EC; }
    a { display:inline-block; min-height:56px; line-height:56px; padding:0 24px; border-radius:12px; background:#C5A059; color:#0E2820; font-size:20px; font-weight:900; text-decoration:none; }
  </style>
</head>
<body>
  <main>
    <h1>종료된 과거 문서입니다 (410 Gone)</h1>
    <p>요청하신 과거 아카이브 문서는 사이트 개편과 함께 영구 종료되었습니다. 백운호 무료 라디오와 5070 가족 사랑방은 아래 홈에서 바로 이용하실 수 있습니다.</p>
    <a href="https://paradise-hero.com/">김쌤의영웅라디오 사랑방으로 이동</a>
  </main>
</body>
</html>`;
  return new Response(html, {
    status: 410,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Robots-Tag': 'noindex, nofollow',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
