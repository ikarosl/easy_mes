import jwt from 'jsonwebtoken';

const { JWT_SECRET, JWT_ISSUER, JWT_AUDIENCE, NODE_ENV } = process.env;
if (NODE_ENV === 'production' || JWT_ISSUER !== 'easy-mes-supplier-local'
    || JWT_AUDIENCE !== 'easy-mes-supplier-dev' || !JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('请使用独立开发库配套的本地签发者、接收方和至少 32 位的随机密钥，签发者和接收方的取值见根目录 .env.example。');
}

const permissions = ['procurement:suppliers:view', 'procurement:suppliers:create', 'procurement:suppliers:update'];
const token = jwt.sign({ permissions }, JWT_SECRET, {
  algorithm: 'HS256',
  issuer: JWT_ISSUER,
  audience: JWT_AUDIENCE,
  subject: '1',
  expiresIn: '15m',
});
process.stdout.write(token);
