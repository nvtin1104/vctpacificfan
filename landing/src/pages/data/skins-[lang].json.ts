import type { APIRoute } from 'astro';
import { langPaths, type Lang } from '../../i18n';
import { gameData } from '../../lib/games';

export const getStaticPaths = langPaths;
export const GET: APIRoute = ({ params }) => new Response(JSON.stringify(gameData(params.lang as Lang)), { headers: { 'Content-Type': 'application/json' } });
