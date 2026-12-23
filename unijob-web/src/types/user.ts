import type { Timestamp } from 'firebase/firestore';

/** users/{uid}: mọi thành viên đã đăng nhập đều đọc được. Tên và ảnh do server ghi từ tài khoản Google. */
export interface PublicUser {
  uid: string;
  displayName: string;
  photoURL: string;
  faculty: string;
  department: string;
  bio: string;
  skills: string[];
  /** ratingAverage trừ 0.1 × penaltyPoints, tối thiểu 0; do server ghi (Cloud Functions). */
  ratingScore: number;
  /** Số đánh giá nhận được; do server ghi (Cloud Functions). */
  totalRatings: number;
  /** Số job đang làm; do server ghi (Cloud Functions). */
  activeJobCount: number;
  maxJobLimit: number;
  /** Điểm trung bình các đánh giá; do server ghi (Cloud Functions). */
  ratingAverage?: number;
  /** Tổng điểm phạt uy tín; do server ghi (Cloud Functions). */
  penaltyPoints?: number;
  /** Số job đã hoàn thành; do server ghi (Cloud Functions). */
  completedJobs?: number;
  isAnonymous: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** userPrivate/{uid}: chỉ chủ tài khoản đọc được. */
export interface PrivateProfile {
  email: string;
  phone: string;
  studentId: string;
  bookmarks: string[];
}

/** Hồ sơ đầy đủ của chính người đang đăng nhập. */
export interface User extends PublicUser, PrivateProfile {}

export type UserCreateInput = Omit<User, 'createdAt' | 'updatedAt'>;

export type UserProfile = Pick<User, 'uid' | 'displayName' | 'photoURL' | 'faculty' | 'ratingScore' | 'totalRatings'>;

/** Các trường hồ sơ người dùng được phép tự sửa; tên, ảnh, uy tín và bộ đếm do server ghi. */
export type ProfileEditInput = Partial<
  Pick<User, 'faculty' | 'department' | 'studentId' | 'phone' | 'bio' | 'skills' | 'isAnonymous'>
>;
