import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';
import chalk from 'chalk'

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  const getPort = async(port:number)=>{
    try{
      await app.listen(process.env.PORT ?? port);
      console.log(chalk.green.bold("+------------------------------+"))
      console.log(chalk.green.bold(`|                              |`))
      console.log(chalk.green.bold(`| SERVER STARTED! PORT: ${port}|`))
      console.log(chalk.green.bold(`|                              |`))
      console.log(chalk.green.bold("+------------------------------+"))
      return true
    }catch(e){
      await app.listen(0); 
      console.log(chalk.red.bold(`Port ${port} used! Retry with: ${port+1}...`))
      return false
    }
  }
  let portTrue = false
  let port = 3000
  while (!portTrue){
    portTrue = await getPort(port)
    port+=1
  }
}
await bootstrap();
