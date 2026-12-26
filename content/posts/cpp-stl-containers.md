---
title: "【C++】 STL容器"
date: "2026-07-09"
description: "整理 vector、queue、stack 等 C++ STL 容器的基本用法和常用操作。"
category: "计算机基础"
tags: ["C++","STL","容器"]
status: "published"
cover: ""
sample: false
---
### vector数组

#### 定义：

> vector 是C++ STL的一个容器类，
>
> 用于存储和管理的动态数组。

#### 操作

1. 定义

```cpp
vector<数据类型、结构体> 名称
vector<int> a;
```

1. 添加元素 (1)尾插

```cpp
a.push_back(x)
```

(2)删除

```cpp
a.pop_back() // 无参数
```

(3)访问元素

```cpp
int x = a[0] // 通过下标访问前提所以内容
```

(4) 大小

```cpp
int size = a.size() // 获取当前元素个数
```

(5) 清空

```cpp
a.clear()
```

(6) 判断是否为空

```cpp
a.empty()
```

(7) 初始化

```cpp
vector<int> b(n,0)    // 创建一个包含n个元素的vector，初始值为0
vector<int> c(b)
```

1. 二维 (1)  初始化

```cpp
vector<vector<int>> d(n, vector<int>(m, 0)) // 创建一个n行，m列的二维vector，初始值为0
```

(2) 查找末尾元素

```cpp
d.back()
```

(3) 查找首个元素

```cpp
a.front()
```

### queue队列

#### 定义：

> queue 是C++ STL的一个容器类，
>
> 特性是先进先出，后进后出。

#### 操作

1. 定义

```cpp
queue<数据类型、结构体> 名称
queue<int> q;
```

1. 元素操作 （1）尾部插入

```cpp
q.push(x) // x 为插入元素
```

（2）头部弹出

```cpp
q.pop() //pop里没有参数
```

（3）查看头部元素

```cpp
q.front()
```

（4）查看尾部元素

```cpp
q.back()
```

（5）查看队列长度

```cpp
q.size()
```

（6）查看队列是否为空

```cpp
q.empty()
```

「注意」：该函数空返回`true`,非空返回`false`。所以我们判断是否非空时一般这么写：

```cpp
if(!q.empty())
{
	 // TODO
}
```

### stack栈

#### 定义：

> stack 是C++ STL的一个容器类，
>
> 特性是先进后出，后进先出。

#### 操作

1. 定义

```cpp
stack<数据类型、结构体> 名称
stack<int> t;
```

1. 元素操作（关于栈我们一般称顶部和底部） （1）顶部插入

```cpp
t.push()
```

（2）顶部弹出

```cpp
t.pop()
```

（3）查看顶部元素

```cpp
t.top()
```

（4）查看栈长度

```cpp
t.size()
```

（5）查看栈是否为空

```cpp
t.empty()
```

「注意」：该函数空返回`true`,非空返回`false`。所以我们判断是否非空时一般这么写：

```cpp
if(!t.empty())
{
	 // TODO
}
```
