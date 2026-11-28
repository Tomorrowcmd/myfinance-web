/**
 * 统一请求层：
 * - 基于 axios 封装，自动携带 token、统一错误提示、自动解包 { code, message, data }
 * - 开启 mock 时请求不会真正发出，由 src/mock 内的模拟数据直接响应
 */
import axios from 'axios'
import type { AxiosRequestConfig, AxiosResponse } from 'axios'
import { ElMessage } from 'element-plus'
import type { ApiResult } from '@/types'
import { isMockEnabled, mockAdapter } from '@/mock'

/** 登录 token 在 localStorage 中的存储键名 */
export const TOKEN_KEY = 'myfinance_token'

/** 后端业务状态码中视为成功的取值（0 或 200 都算成功） */
const SUCCESS_CODES = [0, 200]

// 创建 axios 实例，所有请求共用这份基础配置
export const service = axios.create({
  // 请求前缀：优先取环境变量，未配置时默认 /api（开发环境由 Vite 代理转发到后端）
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  // 请求超时时间：20 秒
  timeout: 20_000,
  // 默认以 JSON 格式提交数据
  headers: { 'Content-Type': 'application/json' },
})

// mock 开关打开时，替换 axios 的适配器为本地模拟实现，请求不再经过网络
if (isMockEnabled) {
  service.defaults.adapter = mockAdapter
}

// 请求拦截器：每次发请求前自动把 token 附加到 Authorization 请求头
service.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

/** 登录失效处理：清除本地 token，并在当前不在登录页时整页跳转到登录页 */
function redirectToLogin(): void {
  // token 已失效，先删掉，避免后续请求继续携带无效 token
  localStorage.removeItem(TOKEN_KEY)
  // 已经在登录页（无论 hash 路由还是 history 路由）就不重复跳转
  if (!window.location.hash.includes('/login') && !window.location.pathname.includes('/login')) {
    window.location.href = `${import.meta.env.BASE_URL}login`
  }
}

// 响应拦截器：成功原样放行，失败统一处理
service.interceptors.response.use(
  (response: AxiosResponse) => response,
  (error) => {
    // 主动取消的请求（如页面切换时取消）属于正常行为，静默拒绝即可
    if (axios.isCancel(error)) return Promise.reject(error)
    const response = error.response as AxiosResponse<ApiResult> | undefined
    // 401：登录状态失效，提示并跳回登录页
    if (response?.status === 401) {
      ElMessage.error('登录状态已失效，请重新登录')
      redirectToLogin()
      return Promise.reject(error)
    }
    // 其他错误按优先级取提示文案：
    // 1. 后端返回的 message；2. 请求超时；3. 有响应则显示状态码；4. 无响应说明网络异常/后端未启动
    const message =
      response?.data?.message ||
      (error.code === 'ECONNABORTED' ? '请求超时，请稍后重试' : '') ||
      (response ? `请求失败（${response.status}）` : '网络异常，请检查后端服务是否启动')
    ElMessage.error(message)
    // 继续把错误抛出，让调用方的 catch 也能感知到失败
    return Promise.reject(error)
  },
)

/**
 * 类型守卫：判断响应体是否为标准的 { code, message, data } 结构
 * 满足条件：非空、是对象、含 code 字段、且含 data 或 message 至少其一
 * 返回 true 时，TS 会在后续代码中把 body 收窄为 ApiResult 类型
 */
function isApiResult(body: unknown): body is ApiResult {
  return (
    !!body &&
    typeof body === 'object' &&
    'code' in body &&
    ('data' in body || 'message' in body)
  )
}

/** 统一请求入口：自动解包 { code, message, data } 结构 */
export async function http<T>(config: AxiosRequestConfig): Promise<T> {
  const response = await service.request<ApiResult<T>>(config)
  const body = response.data
  if (isApiResult(body)) {
    // 业务状态码不成功：弹出后端错误信息并抛错，中断调用方的后续逻辑
    if (!SUCCESS_CODES.includes(body.code)) {
      const message = body.message || '请求失败'
      ElMessage.error(message)
      throw new Error(message)
    }
    // 成功时只返回 data 部分，调用方拿到的就是纯业务数据
    return body.data
  }
  // 非标准结构的响应（如裸数据）原样透传
  return body as unknown as T
}

/** GET 请求，参数通过 query string 传递 */
export function get<T>(url: string, params?: object): Promise<T> {
  return http<T>({ url, method: 'get', params })
}

/** POST 请求，参数放在请求体中 */
export function post<T>(url: string, data?: unknown): Promise<T> {
  return http<T>({ url, method: 'post', data })
}

/** PUT 请求，用于更新资源 */
export function put<T>(url: string, data?: unknown): Promise<T> {
  return http<T>({ url, method: 'put', data })
}

/** DELETE 请求，参数通过 query string 传递 */
export function del<T>(url: string, params?: object): Promise<T> {
  return http<T>({ url, method: 'delete', params })
}

/** 文件下载（CSV / JSON），后端返回二进制流 */
export async function download(
  url: string,
  params: object,
  fileName: string,
): Promise<void> {
  // 以 blob 方式接收二进制文件流
  const response = await service.request<Blob>({
    url,
    method: 'get',
    params,
    responseType: 'blob',
  })
  const blob = response.data
  // 后端返回 JSON 说明导出失败（如权限不足），解析出错误信息提示，不触发下载
  if (blob.type.includes('application/json')) {
    const text = await blob.text()
    try {
      const body = JSON.parse(text) as ApiResult
      ElMessage.error(body.message || '导出失败')
    } catch {
      ElMessage.error('导出失败')
    }
    return
  }
  // 正常文件：创建临时 <a download> 标签触发浏览器下载，用完即清理
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  // 释放对象 URL，避免内存泄漏
  URL.revokeObjectURL(link.href)
}
