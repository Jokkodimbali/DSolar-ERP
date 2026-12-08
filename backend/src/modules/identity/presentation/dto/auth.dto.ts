import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
export class LoginDto {
  @ApiProperty({ example: 'admin@dsolar.sn' })
  @IsEmail()
  @MaxLength(254)
  @SwaggerField({ type: String, format: 'email', maxLength: 254 })
  email!: string;
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  @SwaggerField({ type: String, format: 'password', writeOnly: true, maxLength: 1024 })
  password!: string;
}
export class RefreshDto {
  @ApiProperty()
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  @SwaggerField({ type: String, writeOnly: true, maxLength: 4096, minLength: 20 })
  refreshToken!: string;
}

export class UpdateProfileDto {
  @ApiProperty({ example: 'Awa Ndiaye', minLength: 2, maxLength: 180 })
  @IsString()
  @MinLength(2)
  @MaxLength(180)
  fullName!: string;

  @ApiProperty({ example: 'awa@dsolar.sn', format: 'email', maxLength: 254 })
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ format: 'password', writeOnly: true, maxLength: 1024 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  currentPassword!: string;

  @ApiProperty({ format: 'password', writeOnly: true, minLength: 12, maxLength: 1024, required: false })
  @IsOptional()
  @IsString()
  @MinLength(12)
  @MaxLength(1024)
  newPassword?: string;

  @ApiProperty({ format: 'password', writeOnly: true, minLength: 12, maxLength: 1024, required: false })
  @IsOptional()
  @IsString()
  @MinLength(12)
  @MaxLength(1024)
  confirmNewPassword?: string;
}
