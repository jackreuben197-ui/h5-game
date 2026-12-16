# 折叠屏与分屏适配

以窗口实际可用尺寸适配内外屏、横竖屏及 Split View，不按机型 UA 选择布局。一级页面沿用 600px 桌面断点，窗口变化不会重新挂载路由。

- 大厅内容分别避让四边安全区，底栏在左右安全区之间居中，桌面底栏同样保留底部边距。
- iOS 主屏幕模式读取四边 CSS 安全区，变化时通过 `h5:safe-area-changed` 补发 bridge 几何数据；顶部为 0 时仍传递左右、底部边距，恢复为 0 时清除旧值。
- 主屏幕全屏保留既有 `screen.height` 高度补偿；窗口宽度与屏幕不同的分屏场景使用窗口高度。键盘打开和关闭过渡期间继续冻结逻辑画布高度。
- MX 仓库的 `deps/h5-game` 是发布使用的源码副本，相关修复需要同步；开发联调使用同级 H5 时不能替代内置副本的发布检查。

回归：

```sh
pnpm test
pnpm build
H5_AUDIT_BASE=http://127.0.0.1:5175 H5_PLAYWRIGHT_MODULE=/path/to/playwright-core/index.mjs node tests/fixtures/verify-foldable.mjs
```

浏览器脚本覆盖同页开合、内屏横竖持、窄分屏、同尺寸左右安全区交换、底栏命中和路由节点连续性。单元回归补充主屏幕分屏/恢复、四边安全区清零及顶部为 0 时的 bridge 通知。自动测试使用 Chromium 移动触控模拟，不代表实体 iPhone Duo、原生宿主多窗口或真实对局验收。

平台依据：[Apple 的 iPhone Duo 适配指导](https://developer.apple.com/videos/play/tech-talks/111461/)、[WebKit 的四边安全区说明](https://webkit.org/blog/7929/designing-websites-for-iphone-x/)。有物理遮挡铰链的双屏设备仍需独立验证 viewport segments；本轮未实现跨铰链的双栏牌桌。
