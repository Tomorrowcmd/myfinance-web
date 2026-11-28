/**
 * 认证与个人资料相关接口
 * 对应后端前缀：/api/auth（登录 / 注册 / 退出 / 个人资料 / 修改密码）
 */
import { get, post, put } from './request'
import type {
  LoginParams,
  LoginResult,
  PasswordForm,
  ProfileForm,
  RegisterParams,
  User,
} from '@/types'

/** 登录 */
export function login(data: LoginParams) {
  return post<LoginResult>('/auth/login', data)
}

/** 注册 */
export function register(data: RegisterParams) {
  return post<LoginResult>('/auth/register', data)
}

/** 退出登录 */
export function logout() {
  return post<void>('/auth/logout')
}

/** 获取当前登录用户 */
export function getProfile() {
  return get<User>('/auth/profile')
}

/** 更新个人资料 */
export function updateProfile(data: ProfileForm) {
  return put<User>('/auth/profile', data)
}

/** 修改密码 */
export function updatePassword(data: PasswordForm) {
  return put<void>('/auth/password', data)
}
