# pdf.js（自托管）

迹理用它来抽取 PDF 正文。**只做本地解析，不上传任何文件。**

| 项 | 值 |
|---|---|
| 版本 | `pdfjs-dist@4.10.38`（legacy build） |
| 来源 | `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/` |
| 文件 | `pdf.min.mjs`、`pdf.worker.min.mjs` |
| 许可证 | Apache-2.0（见 pdf.js 仓库） |

## 为什么自带而不是走 CDN

走 CDN 意味着每次打开都可能向第三方发请求，与本项目「不上传、不多连一个域」的主张冲突。
自托管后它和项目自己的代码一样从 GitHub Pages 加载，**只有加载代码这一次请求，没有数据外发**。

## 加载策略

- **懒加载**：只有第一次点「抽正文」且确实遇到 PDF 时，才动态 `import` 这一份
- 不点就永远不下载，首屏体积不受影响
- 解析在浏览器内的 worker 里完成，文件字节全程留在本机内存

## 升级方式

```bash
curl -L -o vendor/pdfjs/pdf.min.mjs        https://cdn.jsdelivr.net/npm/pdfjs-dist@<版本>/legacy/build/pdf.min.mjs
curl -L -o vendor/pdfjs/pdf.worker.min.mjs https://cdn.jsdelivr.net/npm/pdfjs-dist@<版本>/legacy/build/pdf.worker.min.mjs
```

升级后跑 `node tests/pdfText.test.js`——它会用真的 pdf.js 解析一份现场生成的 PDF，验证没坏。
