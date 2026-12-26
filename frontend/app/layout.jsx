import './course.css';
export const metadata = {title: '片刻 · 电影推荐', description: '基于 Spark ALS 的电影推荐'};
export const viewport = {themeColor: '#121212', colorScheme: 'dark'};
export default function Layout({children}) { return <html lang="zh-CN"><body>{children}</body></html>; }
