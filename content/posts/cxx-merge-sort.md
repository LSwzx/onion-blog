---
title: "【C++】归并排序 (Merge Sort)"
date: "2026-12-20"
description: "归并排序的分治思路、双指针合并、迭代与递归写法、逆序对应用和常见错误整理。"
category: "算法笔记"
tags: ["C++","排序","分治"]
status: "published"
cover: ""
sample: false
---
感谢Claude麻麻修改我的笔记

---

## 一. 概念

**字面意思**: 将两个有序序列合并为一个有序序列.

归并排序是**分治思想**的典型代表, 分三步:

1. **分**: 把当前区间从中间切成左右两半.
2. **治**: 分别把左右两半排好序 (递归, 直到区间长度为 1, 长度为 1 的序列天然有序).
3. **合**: 把两个有序的半区间合并成一个有序区间. **核心操作就在这一步**.

#### 图解

以 `[5, 2, 4, 7, 1, 3, 2, 6]` 为例:

```
            [5 2 4 7 1 3 2 6]
             /             \
        [5 2 4 7]       [1 3 2 6]        <- 分
         /     \         /     \
      [5 2]  [4 7]    [1 3]  [2 6]
      / \     / \      / \    / \
     [5][2] [4][7]   [1][3] [2][6]       <- 分到长度为 1
      \ /     \ /      \ /    \ /
      [2 5]  [4 7]    [1 3]  [2 6]       <- 合
         \     /         \     /
        [2 4 5 7]       [1 2 3 6]
             \             /
            [1 2 2 3 4 5 6 7]
```

#### 特点一览

| 项目 | 结论 |
| --- | --- |
| 时间复杂度 | 最好 / 平均 / 最坏**都是 O(n log n)** |
| 空间复杂度 | O(n) (需要辅助数组 `tmp`) |
| 稳定性 | **稳定** (合并时相等元素先取左边, 即 `a[i] <= a[j]`) |
| 是否原地 | 否 |

> 为什么是 O(n log n)? 一共分 log n 层, 每层合并的总工作量都是 O(n).

#### 和快速排序对比

|  | 归并排序 | 快速排序 |
| --- | --- | --- |
| 最坏时间 | O(n log n) | O(n²) (可用随机化避免) |
| 额外空间 | O(n) | O(log n) |
| 稳定性 | 稳定 | 不稳定 |
| 适合场景 | 要求稳定 / 链表 / 外部排序 / 求逆序对 | 内存排序, 常数小, 通常更快 |

---

### 二. 核心: 合并两个有序序列 (双指针)

不管迭代还是递归, 最关键的都是这一段. 设两个有序区间 `[l, mid]` 和 `[mid+1, r]`:

```cpp
int i = l, j = mid + 1, k = l;
while (i <= mid && j <= r)
{
	if (a[i] <= a[j]) tmp[k++] = a[i++];   // 相等时取左边, 保证稳定
	else              tmp[k++] = a[j++];
}
while (i <= mid) tmp[k++] = a[i++];        // 左边有剩余
while (j <= r)   tmp[k++] = a[j++];        // 右边有剩余
for (int p = l; p <= r; p++) a[p] = tmp[p]; // 写回原数组
```

要点:

- 三个指针: `i` 扫左半, `j` 扫右半, `k` 写入 `tmp`.
- 两个 `while` 收尾: 左右两边**至多只有一边有剩余**, 剩余部分本身已经有序, 直接接到后面.
- 最后要把 `tmp[l..r]` **写回** `a`, 否则上一层看到的还是旧数据.

---

### 三. 迭代法 (自底向上, 枚举长度)

不用递归, 直接**枚举每段的长度** `len = 1, 2, 4, 8, ...`, 每次把相邻两段合并.

- `len = 1`: 把每个元素看作一段, 两两合并成长度 2 的有序段.
- `len = 2`: 把长度 2 的段两两合并成长度 4 的有序段.
- 以此类推, 直到 `len >= n`.

这里用**左闭右开**区间 `[st, mid)` 和 `[mid, end)`, 注意 `mid` 和 `end` 要用 `min` 防止越界 (最后一段可能不够长).

```cpp
#include <bits/stdc++.h>
using namespace std;

int n;

int main()
{
	ios::sync_with_stdio(false);
	cin.tie(nullptr);

	cin >> n;

	vector<int> a(n), tmp(n);
	for (int i = 0; i < n; i++)
	{
		cin >> a[i];
	}

	for (int len = 1; len < n; len *= 2)
	{
		for (int st = 0; st < n; st += len * 2)
		{
			int mid = min(st + len, n);       // 左段 [st, mid)
			int end = min(st + len * 2, n);   // 右段 [mid, end)

			int i = st, j = mid, k = st;
			while (i < mid && j < end)
			{
				if (a[i] <= a[j])
				{
					tmp[k++] = a[i++];
				}
				else
				{
					tmp[k++] = a[j++];
				}
			}

			while (i < mid) tmp[k++] = a[i++];
			while (j < end) tmp[k++] = a[j++];

			for (int p = st; p < end; p++)
			{
				a[p] = tmp[p];
			}
		}
	}

	for (int i = 0; i < n; i++)
	{
		cout << a[i] << '\n';
	}
	return 0;
}
```

优点: 没有递归开销, 不会爆栈. 缺点: 思路没递归直观.

> 小提醒: 当 `st + len * 2` 接近 `INT_MAX` 时可能溢出, n 很大 (接近 2×10⁹) 时才会遇到, 普通题目不用担心.

---

### 四. 递归法 (自顶向下)

直接照着"分 → 治 → 合"写. 这里用**左右都闭**区间 `[l, r]`.

```cpp
#include <bits/stdc++.h>
using namespace std;

int n;

void MergeSort(vector<int>& a, vector<int>& tmp, int l, int r)
{
	if (l >= r) return;                 // 递归出口: 区间长度 <= 1

	int mid = l + (r - l) / 2;          // 写成这样可以避免 l + r 溢出
	MergeSort(a, tmp, l, mid);          // 分: 左半
	MergeSort(a, tmp, mid + 1, r);      // 分: 右半

	int i = l, j = mid + 1, k = l;      // 合
	while (i <= mid && j <= r)
	{
		if (a[i] <= a[j])
		{
			tmp[k++] = a[i++];
		}
		else
		{
			tmp[k++] = a[j++];
		}
	}
	while (i <= mid) tmp[k++] = a[i++];
	while (j <= r) tmp[k++] = a[j++];

	for (int p = l; p <= r; p++)
	{
		a[p] = tmp[p];
	}
}

int main()
{
	ios::sync_with_stdio(false);
	cin.tie(nullptr);

	cin >> n;

	vector<int> a(n), tmp(n);
	for (int i = 0; i < n; i++)
	{
		cin >> a[i];
	}

	if (n > 0)
	{
		MergeSort(a, tmp, 0, n - 1);
	}

	for (int i = 0; i < n; i++)
	{
		cout << a[i] << '\n';
	}

	return 0;
}
```

递归深度只有 log n, 所以不用担心爆栈.

---

### 五. 两种写法对比

|  | 迭代法 | 递归法 |
| --- | --- | --- |
| 方向 | 自底向上 | 自顶向下 |
| 区间写法 | 左闭右开 `[st, mid)` | 左右闭 `[l, r]` |
| 好理解程度 | 稍绕 | 直观 |
| 栈开销 | 无 | O(log n) |
| 扩展性 | 一般 | 好 (改一改就能求逆序对) |

---

### 六. 经典应用: 求逆序对

**逆序对**: 下标 `i < j` 且 `a[i] > a[j]` 的数对.

归并过程中, 当右边的 `a[j]` 比左边的 `a[i]` **小**时, 说明左半区间中 `a[i..mid]` 的所有数都比 `a[j]` 大 (因为左半已经有序), 这就一次性贡献了 `mid - i + 1` 个逆序对.

只需要在合并的 `else` 分支加一行:

```cpp
long long ans = 0;   // 逆序对最多 n*(n-1)/2, 必须用 long long

void MergeSort(vector<int>& a, vector<int>& tmp, int l, int r)
{
	if (l >= r) return;

	int mid = l + (r - l) / 2;
	MergeSort(a, tmp, l, mid);
	MergeSort(a, tmp, mid + 1, r);

	int i = l, j = mid + 1, k = l;
	while (i <= mid && j <= r)
	{
		if (a[i] <= a[j])
		{
			tmp[k++] = a[i++];
		}
		else
		{
			ans += mid - i + 1;     // 关键: 左边剩余的都比 a[j] 大
			tmp[k++] = a[j++];
		}
	}
	while (i <= mid) tmp[k++] = a[i++];
	while (j <= r) tmp[k++] = a[j++];

	for (int p = l; p <= r; p++) a[p] = tmp[p];
}
```

---

### 七. 常见错误

1. **忘记写回**: 合并完只写了 `tmp`, 没有把 `tmp[l..r]` 拷回 `a`.
2. **`<=` 写成 `<`**: 结果依然有序, 但**失去稳定性**; 求逆序对时还会多算 (相等的不算逆序).
3. **`n = 0` 时递归 `MergeSort(0, -1)`**: 虽然 `l >= r` 能兜住, 但加个 `n > 0` 判断更保险.
4. **区间开闭混用**: 同一份代码里要么全用 `[l, r]`, 要么全用 `[l, r)`, 不要混着写.
5. **逆序对用 `int`**: 会溢出, 要用 `long long`.
6. **输出用 `endl`**: 数据量大时每次都刷新缓冲区, 很慢, 用 `'\n'`.

---

### 八. 练习题

- 洛谷 P1177 【模板】排序: 直接当模板用.
- 洛谷 P1908 逆序对: 归并排序求逆序对.
- 洛谷 P1774 最接近神的人: 本质是求逆序对 (相邻交换的最少次数).
- LeetCode 912 排序数组 / LeetCode 315 计算右侧小于当前元素的个数: 进阶练习.

---

### 九. 总结

- 一句话: **分到最小, 再把有序的小段两两合并**.
- 关键操作: **双指针合并两个有序序列**, 写熟这一段就够了.
- 记住三个结论: **O(n log n) 稳定、需要 O(n) 额外空间、能求逆序对**.
