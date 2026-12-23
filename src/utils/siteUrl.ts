import sites from '../../scripts/world-time-sites.json';

type Site = keyof typeof sites;

/** 正式站之间跨域跳转，本地预览和子路径构建共用同一个根目录。 */
export function siteUrl(from: Site, to: Site): string {
  if (window.location.hostname === sites[from].domain) {
    return `https://${sites[to].domain}/`;
  }
  const base = import.meta.env.BASE_URL;
  const root = base === './' && from !== 'main' ? '../' : base;
  return root + sites[to].entry.replace(/index\.html$/, '');
}
