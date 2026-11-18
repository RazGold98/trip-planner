import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { User, UserDocument } from './user.schema';

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private readonly userModel: Model<User>) {}

  /**
   * Inserts a new user. Expects an already-hashed password.
   * Throws a MongoServerError with code 11000 if the email already exists.
   */
  async create(email: string, passwordHash: string): Promise<UserDocument> {
    return this.userModel.create({ email, passwordHash });
  }

  /** Case-insensitive lookup (emails are stored lowercase). */
  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email: email.trim().toLowerCase() }).exec();
  }

  async findById(id: string): Promise<UserDocument | null> {
    return this.userModel.findById(id).exec();
  }
}
