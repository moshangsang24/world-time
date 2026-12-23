import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

/** 首屏 3D 要用到的文件；贴图与 GlobeScene.loadEarth 的第一批一致 */
const GLOBE_FILES =
  /^assets\/((GlobeScene|Globe3D|three)-.*\.js|earth-(day-small|lights-small|relief|water)-.*\.webp)$/

/**
 * 解析 HTML 时就开始下载 3D 代码和贴图，不用等主程序跑起来再一层层发现。
 * 用户上次停在 2D 时不提前下载。
 */
const preloadGlobe = (): Plugin => {
  let base = '/'
  return {
    name: 'preload-globe',
    apply: 'build',
    configResolved(config) {
      base = config.base
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle, path: page }) {
        // 其他页面不用地球
        if (page !== '/index.html') return html
        const files = Object.keys(bundle ?? {}).filter(file =>
          GLOBE_FILES.test(file)
        )
        // 文件改名后没匹配上会悄悄退回慢的加载方式，直接让构建失败
        if (files.length !== 7) {
          throw new Error(`预加载清单应有 7 个文件，实际：${files.join(', ')}`)
        }
        const urls = JSON.stringify(files.map(file => base + file))
        const script = `(function(){try{var s=JSON.parse(localStorage.getItem('world-time-settings'));if(s&&s.state.preferredView==='2d')return}catch(e){}
${urls}.forEach(function(u){var l=document.createElement('link');if(/js$/.test(u))l.rel='modulepreload';else{l.rel='preload';l.as='image'}l.crossOrigin='anonymous';l.fetchPriority='low';l.href=u;document.head.appendChild(l)})})()`
        // 放在样式表前面，否则要等样式下载完才执行；放在 charset 后面，因为它必须靠前
        const anchor = '<meta charset="UTF-8" />'
        if (!html.includes(anchor)) throw new Error(`index.html 里找不到 ${anchor}`)
        return html.replace(anchor, `${anchor}\n    <script>${script}</script>`)
      },
    },
  }
}

export default defineConfig({
  plugins: [react(), preloadGlobe()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@components': path.resolve(__dirname, './src/components'),
      '@utils': path.resolve(__dirname, './src/utils'),
      '@hooks': path.resolve(__dirname, './src/hooks'),
      '@store': path.resolve(__dirname, './src/store'),
      '@data': path.resolve(__dirname, './src/data'),
    }
  },
  build: {
    target: 'es2020',
    // 让 5 kB 的占位图 earth-poster.webp 直接内嵌进首屏包
    assetsInlineLimit: 6 * 1024,
    // three.js 单独一个按需加载的包，约 500 kB（gzip 130 kB）
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        island: path.resolve(__dirname, 'island/index.html'),
        chaos: path.resolve(__dirname, 'chaos/index.html'),
      },
      output: {
        manualChunks: {
          'luxon': ['luxon'],
          // 地球和造岛共用；只有用到的部分会打进来
          'three': ['three'],
          'react-vendor': ['react', 'react-dom'],
        }
      }
    }
  },
  optimizeDeps: {
    include: ['luxon', 'suncalc', 'three']
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.{ts,tsx}'],
  },
  server: {
    port: 3000,
    open: true
  }
})