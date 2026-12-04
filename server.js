const { createApp } = require('./lib/createApp');

const PORT = Number(process.env.PORT) || 8090;
const app = createApp();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Xưởng in 3D FPOLY Server running on port ${PORT}`);
});
