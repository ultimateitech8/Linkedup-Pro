import { NotFoundException } from '@nestjs/common';
import { db } from './database.js';
import { todaysGames } from './games.js';

type Feed = { url: string; category: string };
type FeedItem = { externalKey: string; title: string; source: string; summary: string; url: string; category: string; publishedAt: Date };
type NewsRow = { id: number; title: string; source: string; summary: string; url: string; category: string; publishedAt: string; readerCount: number };

const feeds: Feed[] = [
  { url: 'https://techcrunch.com/feed/', category: 'Technology' },
  { url: 'https://techcrunch.com/category/startups/feed/', category: 'Startups' },
  { url: 'https://techcrunch.com/category/enterprise/feed/', category: 'Industry' },
  { url: 'https://techcrunch.com/category/venture/feed/', category: 'Business' }
];
const newsRefreshMs = 15 * 60 * 1000;
let refreshPromise: Promise<boolean> | undefined;

function decodeXml(value: string) {
  const entities: Record<string,string> = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ' };
  return value.replace(/^<!\[CDATA\[|\]\]>$/g,'').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi,' ')
    .replace(/<[^>]+>/g,' ').replace(/&(#x[\da-f]+|#\d+|\w+);/gi,(_all,entity: string) => {
      if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2),16));
      if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1),10));
      return entities[entity.toLowerCase()] ?? `&${entity};`;
    }).replace(/\s+/g,' ').trim();
}

function tag(block: string, name: string) {
  return block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`,'i'))?.[1] ?? '';
}

function parseFeed(xml: string, feed: Feed) {
  const results: FeedItem[] = [];
  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const title = decodeXml(tag(block,'title')).slice(0,300);
    const summary = decodeXml(tag(block,'description')).slice(0,900);
    const link = decodeXml(tag(block,'link'));
    const publishedAt = new Date(decodeXml(tag(block,'pubDate')));
    let url: URL;
    try { url = new URL(link); } catch { continue; }
    if (!title || !summary || url.protocol !== 'https:' || Number.isNaN(publishedAt.getTime())) continue;
    results.push({ externalKey: decodeXml(tag(block,'guid')) || url.href, title, summary, url: url.href,
      source: 'TechCrunch', category: feed.category, publishedAt });
    if (results.length === 10) break;
  }
  return results;
}

async function fetchFeed(feed: Feed) {
  const response = await fetch(feed.url, { headers: { Accept: 'application/rss+xml, application/xml;q=0.9',
    'User-Agent': 'LinkedUpPro/1.0 professional-news-reader' }, signal: AbortSignal.timeout(9000) });
  if (!response.ok) throw new Error(`News feed responded with ${response.status}`);
  const xml = await response.text();
  if (xml.length > 2_000_000) throw new Error('News feed response is too large');
  return parseFeed(xml,feed);
}

async function refreshNews() {
  const responses = await Promise.allSettled(feeds.map(fetchFeed));
  const deduplicated = new Map<string,FeedItem>();
  for (const response of responses) if (response.status === 'fulfilled') {
    for (const item of response.value) if (!deduplicated.has(item.url)) deduplicated.set(item.url,item);
  }
  if (!deduplicated.size) throw new Error('No licensed news feed is currently available');
  await Promise.all([...deduplicated.values()].map((item) => db.query(`
    INSERT INTO discovery_news_items(external_key,title,source,summary,url,category,published_at,fetched_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,now())
    ON CONFLICT(external_key) DO UPDATE SET title=EXCLUDED.title,source=EXCLUDED.source,summary=EXCLUDED.summary,
      url=EXCLUDED.url,category=EXCLUDED.category,published_at=EXCLUDED.published_at,fetched_at=now()
  `,[item.externalKey,item.title,item.source,item.summary,item.url,item.category,item.publishedAt])));
  await db.query("DELETE FROM discovery_news_items WHERE published_at < now()-interval '45 days'");
  return true;
}

async function ensureNews() {
  const { rows: [cache] } = await db.query<{ refreshedAt: string|null }>('SELECT max(fetched_at) AS "refreshedAt" FROM discovery_news_items');
  if (cache?.refreshedAt && Date.now()-new Date(cache.refreshedAt).getTime()<newsRefreshMs) return true;
  if (!refreshPromise) refreshPromise = refreshNews().catch(() => false).finally(() => { refreshPromise=undefined; });
  return refreshPromise;
}

async function newsItems() {
  return (await db.query<NewsRow>(`SELECT item.id,item.title,item.source,item.summary,item.url,item.category,
    item.published_at AS "publishedAt",count(read.user_id)::int AS "readerCount"
    FROM discovery_news_items item LEFT JOIN discovery_news_reads read ON read.news_id=item.id
    GROUP BY item.id ORDER BY item.published_at DESC,item.id DESC LIMIT 12`)).rows;
}

async function trendingTopics() {
  return (await db.query<{ hashtag: string; category: string; posts: number }>(`
    WITH tagged AS (
      SELECT p.id,lower((found.tag)[1]) AS hashtag,
        CASE WHEN p.company_id IS NOT NULL THEN 'Industry' ELSE 'Professional discussion' END AS category
      FROM posts p CROSS JOIN LATERAL regexp_matches(p.body,'(#[[:alnum:]_][[:alnum:]_-]{0,49})','g') AS found(tag)
      WHERE p.hidden_at IS NULL AND p.created_at>=now()-interval '30 days' AND p.audience='members'
        AND p.group_id IS NULL AND p.event_id IS NULL
    )
    SELECT hashtag,(array_agg(category ORDER BY id DESC))[1] AS category,count(DISTINCT id)::int AS posts
    FROM tagged GROUP BY hashtag ORDER BY posts DESC,hashtag LIMIT 6
  `)).rows;
}

const challengeDetails = {
  'case-of-the-day': { title: 'Case of the Day', category: 'Daily mystery' },
  'circuit-shift': { title: 'Circuit Shift', category: 'Visual puzzle' }
} as const;

export async function discoverySidebar(member: string) {
  const [newsAvailable,trending,games] = await Promise.all([ensureNews(),trendingTopics(),todaysGames(member)]);
  const news = await newsItems();
  return {
    news, newsError: !newsAvailable && !news.length ? 'Live professional news is temporarily unavailable.' : null,
    trending,
    challenges: games.games.flatMap(({ puzzle,round,stats }) => {
      const id = puzzle.game;
      if (id==='handoff-order' || id==='portfolio-mix') return [];
      return [{ id,...challengeDetails[id], status:round.status, attempts:round.attempts, streak:stats.streak }];
    }),
    challengeDay: games.day
  };
}

export async function openNews(member: string, id: number) {
  const found = await db.query('SELECT 1 FROM discovery_news_items WHERE id=$1',[id]);
  if (!found.rowCount) throw new NotFoundException('This news story is no longer available.');
  await db.query(`INSERT INTO discovery_news_reads(news_id,user_id) VALUES($1,$2) ON CONFLICT(news_id,user_id)
    DO UPDATE SET read_at=now()`,[id,member]);
  const { rows: [item] } = await db.query<NewsRow>(`SELECT item.id,item.title,item.source,item.summary,item.url,item.category,
    item.published_at AS "publishedAt",count(read.user_id)::int AS "readerCount"
    FROM discovery_news_items item LEFT JOIN discovery_news_reads read ON read.news_id=item.id
    WHERE item.id=$1 GROUP BY item.id`,[id]);
  return item;
}
