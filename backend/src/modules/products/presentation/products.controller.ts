import { ApiProperty as SwaggerField } from '@nestjs/swagger';
import { SuccessMessage } from '../../../infrastructure/http/success-message.interceptor';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsUUID } from 'class-validator';
import { PageQueryDto } from '../../../infrastructure/http/page-query.dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessGuard, RequirePermissions } from '../../identity/presentation/access.guard';
import { ProductsService } from '../application/products.service';
import { StoreAccessUseCases } from '../../stores/application/store-access.use-cases';
import { CurrentUserId } from '../../identity/presentation/current-user.decorator';
import { CreateProductDto, UpdateProductDto } from './dto/product.dto';
import { PRODUCT_FAMILY_KEYS } from '../domain/product-family';
class ProductsProductSearchDto extends PageQueryDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  @SwaggerField({ required: false, enum: ['true', 'false'] })
  active?: string;
  @IsOptional()
  @IsIn(['true', 'false'])
  @SwaggerField({ required: false, enum: ['true', 'false'] })
  isSolarPlant?: string;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  categoryId?: string;
  @IsOptional()
  @IsIn(PRODUCT_FAMILY_KEYS)
  @SwaggerField({ required: false, enum: PRODUCT_FAMILY_KEYS })
  family?: (typeof PRODUCT_FAMILY_KEYS)[number];
  @IsOptional() @IsUUID() @SwaggerField({ required: false, type: String, format: 'uuid' }) brandId?: string;
  @IsOptional()
  @IsUUID()
  @SwaggerField({ required: false, type: String, format: 'uuid' })
  taxRegimeId?: string;
}
class ProductsCommercialOptionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID(undefined, { each: true })
  @SwaggerField({ type: [String], format: 'uuid' })
  productIds!: string[];
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID(undefined, { each: true })
  @SwaggerField({ type: [String], format: 'uuid' })
  storeIds!: string[];
}
@ApiTags('Produits')
@ApiBearerAuth()
@UseGuards(AccessGuard)
@Controller('products')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly stores: StoreAccessUseCases,
  ) {}
  @Get() @RequirePermissions('products.read') list(@Query('active') active?: string) {
    if (active !== undefined && active !== 'true' && active !== 'false')
      throw new BadRequestException('Le filtre active doit être true ou false.');
    return this.products.list(active === undefined ? undefined : active === 'true');
  }
  @Get('search')
  @RequirePermissions('products.read')
  async search(@Query() query: ProductsProductSearchDto, @CurrentUserId() actorId: string) {
    const { active, isSolarPlant, ...filters } = query;
    const accessibleStores = await this.stores.listVisible(actorId);
    return this.products.search(
      {
        ...filters,
        active: active === undefined ? undefined : active === 'true',
        isSolarPlant: isSolarPlant === undefined ? undefined : isSolarPlant === 'true',
      },
      accessibleStores.map((store) => store.id),
    );
  }
  @Post('commercial-options')
  @RequirePermissions('products.read')
  async commercialOptions(@Body() input: ProductsCommercialOptionsDto, @CurrentUserId() actorId: string) {
    const allowedStores = await this.stores.listVisible(actorId);
    const allowedIds = new Set(allowedStores.map((store) => store.id));
    // La session peut conserver une liste d’accès de magasin périmée. Toujours
    // restreindre les stocks côté serveur, sans faire échouer la fiche tarifaire.
    const storeIds = [...new Set(input.storeIds)].filter((id) => allowedIds.has(id));
    return this.products.commercialOptions([...new Set(input.productIds)], storeIds);
  }
  @Get(':id') @RequirePermissions('products.read') get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.products.get(id);
  }
  @Post() @RequirePermissions('products.manage') @SuccessMessage('Produit créé avec succès.') create(
    @Body() dto: CreateProductDto,
  ) {
    return this.products.create(dto);
  }
  @Patch(':id') @RequirePermissions('products.manage') @SuccessMessage('Produit mis à jour.') update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.products.update(id, dto);
  }
  @Patch(':id/activate') @RequirePermissions('products.manage') @SuccessMessage('Produit activé.') activate(
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.products.setActive(id, true);
  }
  @Patch(':id/deactivate')
  @RequirePermissions('products.manage')
  @SuccessMessage('Produit désactivé.')
  deactivate(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.products.setActive(id, false);
  }
}
