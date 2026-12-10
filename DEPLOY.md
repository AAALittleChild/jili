# 部署到 GitHub Pages

> 仓库地址：`https://github.com/AAALittleChild/jili.git`
> 目标地址：`https://aaalittlechild.github.io/jili/`

## 为什么我推不上去

我的执行环境**没有外网**，`git ls-remote` 直接报 `schannel: SEC_E_NO_CREDENTIALS`。
所以推送与开启 Pages 这两步需要你在自己的终端里做，大约 3 分钟。

## 一、推送

在项目目录里：

```powershell
cd "D:\a test\jiili"
git remote add origin https://github.com/AAALittleChild/jili.git
git branch -M main
git push -u origin main
```

会要求你登录。**密码已不再支持**，用 Personal Access Token 当密码：

- GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)
- 勾 `repo` 权限，生成后复制 `ghp_...`
- 用户名填 `AAALittleChild`，密码粘贴 token

如果远端已经有内容（比如自动生成的 README），二选一：

```powershell
# 方式 A：把远端历史合进来（推荐）
git pull --rebase origin main
git push -u origin main

# 方式 B：远端是空的/可以覆盖
git push -u origin main --force
```

## 二、开启 Pages

仓库页面 → **Settings** → 左侧 **Pages**：

- Source：**Deploy from a branch**
- Branch：**main**，目录 **/ (root)**
- 点 **Save**

等 1–2 分钟，地址就是 `https://aaalittlechild.github.io/jili/`。

前提：仓库必须是 **public**（免费账号的 Pages 不支持私有仓库）。

## 三、部署后自检（5 个动作）

| # | 动作 | 期望 |
|---|---|---|
| 1 | 打开首页 | 出现 14 个示例文件，带 L1–L4 徽标 |
| 2 | 检索「工资流水」 | 第一条是「工商银行_工资流水.pdf」，带分数与理由 |
| 3 | 点那条结果 | 右侧出现判定证据：命中词、规则、三项得分 |
| 4 | 点「导出报告」 | 下载一份 txt，含产品名与结果明细 |
| 5 | 手机打开同一地址 | 布局变单列；「添加到主屏幕」后全屏运行 |

## 四、两个已知的 Pages 坑

1. **`.mjs` 的 MIME**：GitHub Pages 对 `.mjs` 常返回 `application/octet-stream`，浏览器会拒绝把它当模块加载（页面白屏）。
   **本项目已全部改成 `.js` 规避**（52 条断言回归通过）。不要改回 `.mjs`。
2. **`manifest.webmanifest` 的 MIME**：Pages 可能不返回 `application/manifest+json`，导致「添加到主屏幕」拿不到图标与全屏设置。
   页面功能不受影响，只是 PWA 体验降级。真在意的话，把这个站点挪到 Netlify / Vercel（它们按扩展名给正确 MIME）。

## 五、日常更新

```powershell
git add -A
git commit -m "改动说明"
git push
```

Pages 会自动重新构建，约 1 分钟生效。缓存较顽固时用 `Ctrl+F5`。
