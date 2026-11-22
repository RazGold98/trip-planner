import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CreateTripDto } from './dto/create-trip.dto';
import { Trip, TripDocument } from './trip.schema';

@Injectable()
export class TripsService {
  constructor(@InjectModel(Trip.name) private readonly tripModel: Model<Trip>) {}

  async create(userId: string, dto: CreateTripDto): Promise<TripDocument> {
    const startDate = new Date(dto.startDate);
    const endDate = new Date(dto.endDate);

    if (endDate < startDate) {
      throw new BadRequestException('endDate must not be before startDate');
    }
    return this.tripModel.create({ ...dto, userId, startDate, endDate });
  }

  async findAllForUser(userId: string): Promise<TripDocument[]> {
    return this.tripModel.find({ userId }).sort({ createdAt: -1, id: -1 }).exec();
  }

  async findOneForUser(userId: string, id: string): Promise<TripDocument> {
    const trip = await this.tripModel.findOne({ _id: id, userId }).exec();

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    return trip;
  }
}
