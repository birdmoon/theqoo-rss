import { load } from 'cheerio';
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TARGET_URL = 'https://theqoo.net/diy/category/831246351?filter_mode=normal';
const MAX_POSTS = 15;

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'ko-KR,ko;q=0.9',
};

async function fetchHTML(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.text();
}

async function getPostList() {
  console.log('목록 페이지 수집 중...');
  const html = await fetchHTML(TARGET_URL);
  const $ = load(html);

  const posts = [];
  $('table.bd_lst tbody tr:not(.notice)').each((_, row) => {
    const $row = $(row);
    const $titleCell = $row.find('td.title');
    const $link = $titleCell.find('a').first();
    const hasImage = $titleCell.find('i.fa-images').length > 0;

    if ($link.length && hasImage) {
      let href = $link.attr('href');
      if (href && !href.startsWith('http')) {
        href = 'https://theqoo.net' + href;
      }
      posts.push({
        title: $link.text().trim(),
        url: href,
      });
    }
  });

  console.log(`이미지 게시물 ${posts.length}개 발견`);
  return posts.slice(0, MAX_POSTS);
}

async function getPostDetail(post) {
  try {
    const html = await fetchHTML(post.url);
    const $ = load(html);

    // 본문 내용
    const $content = $('.xe_content').first();
    const textContent = $content.text().trim().substring(0, 500);

    // 이미지 수집
    const images = [];
    $content.find('img').each((_, img) => {
      const src = $(img).attr('src') || $(img).attr('data-src') || '';
      if (src && !src.includes('sketchbook5') && !src.includes('favicon') && !src.includes('xeicon')) {
        images.push(src);
      }
    });

    // a 태그 href에서 이미지 링크
    $content.find('a').each((_, a) => {
      const href = $(a).attr('href') || '';
      if ((href.includes('img.theqoo.net') || href.includes('img-cdn.theqoo.net')) && !images.includes(href)) {
        images.push(href);
      }
    });

    // 날짜
    const dateText = $('.btm_area .side.fr span').text().trim();

    return {
      title: post.title,
      link: post.url,
      description: textContent,
      image: images[0] || '',
      pubDate: dateText,
    };
  } catch (e) {
    console.error(`  오류 (${post.title}): ${e.message}`);
    return {
      title: post.title,
      link: post.url,
      description: '',
      image: '',
      pubDate: '',
    };
  }
}

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildRSS(items) {
  const now = new Date().toUTCString();

  const itemsXml = items.map(item => {
    const imageHtml = item.image
      ? `<p><img src="${escapeXml(item.image)}" alt="${escapeXml(item.title)}" style="max-width:100%;" /></p>`
      : '';
    const descContent = `${imageHtml}<p>${escapeXml(item.description)}</p>`;

    return `
    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <description><![CDATA[${descContent}]]></description>
      ${item.image ? `<enclosure url="${escapeXml(item.image)}" type="image/jpeg" length="0" />` : ''}
      ${item.image ? `<media:content url="${escapeXml(item.image)}" medium="image" />` : ''}
      ${item.image ? `<media:thumbnail url="${escapeXml(item.image)}" />` : ''}
      <guid isPermaLink="true">${escapeXml(item.link)}</guid>
      ${item.pubDate ? `<pubDate>${item.pubDate}</pubDate>` : ''}
    </item>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
  xmlns:media="http://search.yahoo.com/mrss/"
  xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>더쿠 더꾸공방 - 다이어리</title>
    <link>https://theqoo.net/diy/category/831246351</link>
    <description>더쿠 더꾸공방 다이어리 카테고리 - 이미지 포함 최신 게시물</description>
    <language>ko</language>
    <lastBuildDate>${now}</lastBuildDate>
    ${itemsXml}
  </channel>
</rss>`;
}

async function main() {
  const posts = await getPostList();

  const items = [];
  for (let i = 0; i < posts.length; i++) {
    console.log(`[${i + 1}/${posts.length}] ${posts[i].title}`);
    const detail = await getPostDetail(posts[i]);
    items.push(detail);
    // 요청 간격
    await new Promise(r => setTimeout(r, 500));
  }

  const rssXml = buildRSS(items);

  const outDir = join(__dirname, 'public');
  mkdirSync(outDir, { recursive: true });

  const outPath = join(outDir, 'feed.xml');
  writeFileSync(outPath, rssXml, 'utf-8');
  console.log(`\nRSS 저장 완료: ${outPath}`);
  console.log(`게시물 수: ${items.length}`);

  // index.html도 생성
  const indexHtml = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>더쿠 더꾸공방 RSS</title>
  <link rel="alternate" type="application/rss+xml" title="RSS" href="./feed.xml" />
  <style>
    body { font-family: -apple-system, sans-serif; max-width: 600px; margin: 50px auto; padding: 20px; }
    code { background: #f0f0f0; padding: 8px 16px; display: block; margin: 10px 0; border-radius: 4px; }
    .updated { color: #888; font-size: 14px; }
  </style>
</head>
<body>
  <h1>더쿠 더꾸공방 RSS 피드</h1>
  <p>다이어리 카테고리의 이미지 게시물을 RSS로 제공합니다.</p>
  <h3>RSS 주소</h3>
  <code id="rss-url"></code>
  <p>위 주소를 RSS 리더에 등록하세요.</p>
  <p><strong>포함 항목:</strong> 제목, 내용, 대표 이미지, 원본 링크</p>
  <p><strong>업데이트:</strong> 30분마다 자동 갱신</p>
  <p class="updated">마지막 업데이트: ${new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</p>
  <script>
    document.getElementById('rss-url').textContent = location.origin + location.pathname.replace(/\\/$/, '') + '/feed.xml';
  </script>
</body>
</html>`;
  writeFileSync(join(outDir, 'index.html'), indexHtml, 'utf-8');
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
