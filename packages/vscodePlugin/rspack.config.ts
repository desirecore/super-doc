import { Configuration, CopyRspackPlugin } from '@rspack/core';
import * as path from 'path';
import * as fs from 'fs';

const argv = process.argv.join(' ');
const isProduction =
  argv.includes('--mode production') ||
  process.env.RSPACK_BUILD_MODE === 'production' ||
  process.env.NODE_ENV === 'production';

// 构建前清理 dist 目录
const distPath = path.resolve(__dirname, 'dist');
if (fs.existsSync(distPath)) {
  fs.rmSync(distPath, { recursive: true });
}

// VSCode 扩展配置 (Node.js 环境)
const extensionConfig: Configuration = {
  target: 'node',
  mode: 'none',
  entry: {
    extension: './src/extension.ts',
  },
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: '[name].js',
    libraryTarget: 'commonjs2',
    clean: false, // 已手动清理
  },
  devtool: 'nosources-source-map',
  externals: {
    vscode: 'commonjs vscode',
  },
  resolve: {
    extensions: ['.ts', '.js'],
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        loader: 'builtin:swc-loader',
        options: {
          jsc: {
            parser: {
              syntax: 'typescript',
            },
            target: 'es2020',
          },
        },
        type: 'javascript/auto',
      },
    ],
  },
  optimization: {
    minimize: isProduction,
    splitChunks: {
      chunks: 'all',
    },
  },
  performance: {
    hints: isProduction ? 'warning' : false,
  },
};

// MathJax loads these modules at runtime from paths beside its bundled entry point.
const mathJaxRoot = path.dirname(require.resolve('mathjax/es5/tex-svg.js'));

// Webview 配置 (浏览器环境)
const webviewConfig: Configuration = {
  target: 'web',
  mode: isProduction ? 'production' : 'development',
  entry: {
    index: './web-resources/scripts/index.js',
  },
  output: {
    // 输出到 web-resources/dist 以便 webview 直接加载
    path: path.resolve(__dirname, 'web-resources', 'dist'),
    filename: '[name].js',
    libraryTarget: 'umd',
    clean: false,
  },
  devtool: isProduction ? 'hidden-source-map' : 'source-map',
  plugins: [
    new CopyRspackPlugin({
      patterns: [
        { from: path.join(mathJaxRoot, 'input/asciimath.js'), to: 'input/asciimath.js' },
        { from: path.join(mathJaxRoot, 'input/tex/extensions'), to: 'input/tex/extensions' },
        { from: path.join(mathJaxRoot, 'ui/safe.js'), to: 'ui/safe.js' },
      ],
    }),
  ],
  resolve: {
    extensions: ['.ts', '.js'],
  },
  module: {
    rules: [
      {
        test: /\.m?js$/,
        exclude: /node_modules/,
        loader: 'builtin:swc-loader',
        options: {
          jsc: {
            parser: {
              syntax: 'ecmascript',
            },
          },
          env: {
            targets: '> 0.25%, not dead',
          },
        },
        type: 'javascript/auto',
      },
    ],
  },
};

export default [extensionConfig, webviewConfig];
