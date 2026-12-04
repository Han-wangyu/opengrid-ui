# React 17 Ant Design theme overrides use instance keys

Ant Design CSS variable mode isolates each theme by key. React 17 has no `useId`. Without an explicit key, two nested Ant Design theme overrides share the same style selector and whichever one mounts last can change native controls in both grids. [Ant Design v5 CSS Variables](https://5x.ant.design/docs/react/css-variables/)

The adapter assigns a stable key to an explicit light or dark override when its React 17 host enables CSS variables. Ant Design merges the other host settings into the override. A grid using host mode inherits the existing key. The adapter uses the existing theme path for hosts with CSS variable mode disabled and the default key behavior on React 18 and 19.

The grid's theme and native popup container belong to the same ConfigProvider. In React 17 CSS variable mode, host mode supplies the inherited theme to that provider so the host key is also explicit in development.
