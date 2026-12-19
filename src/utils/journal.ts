import { getCollection } from 'astro:content';
import { isPostVisible } from './blog';
import visuals from '@/data/article-visuals.json';
import topics from '@/data/article-topics.json';

export function cover(slug: string, fallback?: string) {
  return (visuals as Record<string, string>)[slug] || fallback;
}

export async function journal() {
  const posts = await getCollection('blog', ({ data }) => isPostVisible(data));
  return posts
    .sort((a, b) => b.data.publishDate.valueOf() - a.data.publishDate.valueOf())
    .map(({ slug, data }) => ({
      u: '/blog/' + slug + '/',
      t: data.title,
      d: data.description,
      by: data.author,
      group: (topics as Record<string, string>)[slug] || data.category,
      s: data.tags?.join(' ') || '',
      stamp: data.publishDate.toISOString().slice(0, 10),
      image: cover(slug, data.featuredImage),
    }));
}
