import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'keeper.kyiv@storekeeper.local' })
  @IsEmail()
  email: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  password: string;
}

export class UserProfile {
  @ApiProperty() id: string;
  @ApiProperty() email: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['STOREKEEPER', 'MANAGER', 'ADMIN'] }) role: 'STOREKEEPER' | 'MANAGER' | 'ADMIN';
  @ApiProperty({ type: [String] }) warehouseIds: string[];
}

export class LoginResponse {
  @ApiProperty() accessToken: string;
  @ApiProperty({ type: UserProfile }) user: UserProfile;
}

export class DemoAccount {
  @ApiProperty() email: string;
  @ApiProperty() name: string;
  @ApiProperty({ enum: ['STOREKEEPER', 'MANAGER', 'ADMIN'] }) role: 'STOREKEEPER' | 'MANAGER' | 'ADMIN';
  @ApiProperty({ type: [String] }) warehouses: string[];
}

export class DemoLoginDto {
  @ApiProperty() @IsEmail() email: string;
}

export class UserSettings {
  @ApiProperty() @IsBoolean() expiryEmails: boolean;
}
