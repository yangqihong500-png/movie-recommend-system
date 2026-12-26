import path from 'node:path';
import {fileURLToPath} from 'node:url';
const nextConfig = { outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)), async rewrites() { return [{source: '/api/:path*', destination: 'http://127.0.0.1:3001/api/:path*'}]; } };
export default nextConfig;
