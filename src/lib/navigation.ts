export interface NavigationItem {
  label: string;
  href: string;
}

/**
 * Phase 4 的静态导航清单。
 * Phase 5 起，文章/项目等条目由模块注册表汇总到这里，不再在各个组件里写死。
 */
export const primaryNavigation: readonly NavigationItem[] = [
  { label: "首页", href: "/" },
  { label: "关于", href: "/about/" },
];
