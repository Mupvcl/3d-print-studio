const { createApp } = require('./lib/createApp');

const PORT = Number(process.env.PORT) || 8090;
const app = createApp();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`3D Print Studio Server running on port ${PORT}`);
});
