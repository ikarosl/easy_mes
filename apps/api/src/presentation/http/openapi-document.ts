import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { RefreshCookie, refreshCookieSecurityScheme } from '../../common/security/refresh-cookie.js';

export function buildApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Easy MES API')
    .setVersion('0.1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' })
    .addCookieAuth(new RefreshCookie().name, { type: 'apiKey' }, refreshCookieSecurityScheme)
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function mountDevelopmentSwagger(app: INestApplication): void {
  const { NODE_ENV, API_SWAGGER_ENABLED } = process.env;
  if (NODE_ENV === 'production') return;
  if (NODE_ENV !== 'development' && API_SWAGGER_ENABLED !== 'true') return;

  SwaggerModule.setup('docs', app, () => buildApiDocument(app), {
    useGlobalPrefix: true,
    raw: ['json'],
    swaggerOptions: { persistAuthorization: false },
  });
}
