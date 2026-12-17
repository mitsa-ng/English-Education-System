import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../../infrastructure/database/prisma.module';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { LoginDto } from './dto/login.dto';
import { RegisterStudentDto } from './dto/register-student.dto';
import { RegisterTeacherDto } from './dto/register-teacher.dto';
import { LoginAttempts, runPasswordWork } from './password-gate';
import { BCRYPT_ROUNDS, TokenService } from './token.service';

export interface AuthResult {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  user: { id: string; role: 'TEACHER' | 'STUDENT' | 'ASSISTANT'; name: string; email?: string | null; username?: string | null };
}

const SIGNUP_CLOSED = '這個站已經有老師了，不開放其他老師註冊。學生請用邀請碼註冊。';
/** 帳號不存在時拿來比對的假 hash；成本要和真的一樣，回應時間才看不出差別。 */
const DUMMY_HASH = `$2b$${BCRYPT_ROUNDS}$C6UzMDM.H6dfI/f/IKcEeO7ZBpUvHzGE9zSnzWn0mUeEW7dGkFlIm`;

@Injectable()
export class AuthService {
  private readonly attempts = new LoginAttempts();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly config: ConfigService,
  ) {}

  async registerTeacher(dto: RegisterTeacherDto): Promise<AuthResult> {
    const signupOpen = Boolean(this.config.get<boolean>('ALLOW_TEACHER_SIGNUP'));
    // 先擋再做其他檢查：不白算密碼，也不透露哪個 email 註冊過
    if (!signupOpen && (await this.prisma.user.count({ where: { role: 'TEACHER' } })) > 0) {
      throw AppException.forbidden(SIGNUP_CLOSED);
    }
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw AppException.conflict(
        ErrorCode.AUTH_EMAIL_ALREADY_USED,
        '此 email 已註冊',
        { email: dto.email },
      );
    }
    const passwordHash = await runPasswordWork(() => bcrypt.hash(dto.password, BCRYPT_ROUNDS));
    const user = await this.prisma.$transaction(async (tx) => {
      if (!signupOpen) {
        // 兩人同時搶註冊時排隊檢查，只有一位會成為站長
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7301)`;
        if ((await tx.user.count({ where: { role: 'TEACHER' } })) > 0) {
          throw AppException.forbidden(SIGNUP_CLOSED);
        }
      }
      return tx.user.create({
        data: { email: dto.email, passwordHash, role: 'TEACHER', name: dto.name },
      });
    });
    return this.buildAuthResult(user.id, 'TEACHER', user.name, user.email, user.username);
  }

  async registerStudent(dto: RegisterStudentDto): Promise<AuthResult> {
    // condition check upfront：username/email 至少一個
    if (!dto.username && !dto.email) {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        'username 與 email 至少填寫一個',
      );
    }

    const klass = await this.prisma.class.findFirst({
      where: {
        inviteCode: dto.inviteCode,
        status: 'ACTIVE',
        archivedAt: null,
        OR: [{ inviteExpiresAt: null }, { inviteExpiresAt: { gt: new Date() } }],
      },
      select: { id: true, teacherId: true },
    });
    if (!klass) {
      throw AppException.gone(
        ErrorCode.AUTH_INVITE_CODE_INVALID,
        '邀請碼無效或已過期',
        { inviteCode: dto.inviteCode },
      );
    }

    if (dto.username) {
      const taken = await this.prisma.user.findUnique({ where: { username: dto.username } });
      if (taken) {
        throw AppException.conflict(ErrorCode.AUTH_USERNAME_TAKEN, '此使用者名稱已被使用', {
          username: dto.username,
        });
      }
    }
    if (dto.email) {
      const taken = await this.prisma.user.findUnique({ where: { email: dto.email } });
      if (taken) {
        throw AppException.conflict(ErrorCode.AUTH_EMAIL_ALREADY_USED, '此 email 已註冊', {
          email: dto.email,
        });
      }
    }

    const passwordHash = await runPasswordWork(() => bcrypt.hash(dto.password, BCRYPT_ROUNDS));

    // 帳號 + 學生檔案 + 班級加入，一個交易單位
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: dto.email,
          username: dto.username,
          passwordHash,
          role: 'STUDENT',
          name: dto.name,
        },
      });
      const student = await tx.student.create({
        data: { teacherId: klass.teacherId, userId: created.id },
      });
      const already = await tx.classEnrollment.findUnique({
        where: { classId_studentId: { classId: klass.id, studentId: student.id } },
      });
      if (already) {
        throw AppException.conflict(ErrorCode.CLASS_ALREADY_ENROLLED, '學生已在該班級中');
      }
      await tx.classEnrollment.create({
        data: { classId: klass.id, studentId: student.id },
      });
      return created;
    });

    return this.buildAuthResult(user.id, 'STUDENT', user.name, user.email, user.username);
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    if (!dto.email && !dto.username) {
      throw AppException.badRequest(
        ErrorCode.COMMON_VALIDATION_FAILED,
        'email 與 username 至少填寫一個',
      );
    }
    const account = dto.email ?? dto.username ?? '';
    this.attempts.hit(account);
    const user = await this.prisma.user.findFirst({
      where: dto.email ? { email: dto.email } : { username: dto.username },
    });
    // 防時序攻擊：使用者不存在也跑一次 hash 比對
    const valid = await runPasswordWork(() => bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_HASH));
    if (!user || !valid) {
      throw AppException.unauthorized(
        ErrorCode.AUTH_INVALID_CREDENTIALS,
        '帳號或密碼錯誤',
      );
    }
    this.attempts.clear(account);
    return this.buildAuthResult(
      user.id,
      user.role,
      user.name,
      user.email,
      user.username,
    );
  }

  private async buildAuthResult(
    userId: string,
    role: 'TEACHER' | 'STUDENT' | 'ASSISTANT',
    name: string,
    email: string | null,
    username: string | null,
  ): Promise<AuthResult> {
    const { accessToken, expiresIn } = this.tokens.issueAccessToken(userId, role);
    const refreshToken = await this.tokens.issueRefreshToken(userId);
    return {
      accessToken,
      expiresIn,
      refreshToken,
      user: { id: userId, role, name, email, username },
    };
  }
}
