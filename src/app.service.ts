import { Injectable, OnModuleInit } from '@nestjs/common';
import { Markup, Telegraf } from 'telegraf';
import OpenAI from 'openai'
import { QdrantClient } from '@qdrant/js-client-rest';
import fs from 'fs'
import { PDFParse } from 'pdf-parse';
import path from 'path'
import mammonth from 'mammoth'
import axios from 'axios'
import { pipeline } from '@xenova/transformers';
import { convertProcessSignalToExitCode } from 'util';
import {Groq} from "groq-sdk";
import { ResponseStream } from 'openai/lib/responses/ResponseStream.mjs';
import { throws } from 'assert';
import { ChartJSNodeCanvas } from 'chartjs-node-canvas';
import { inject } from '@vercel/analytics';
console.log(process.env.API_BOT, "\n", process.env.GEMINI_API,"\n", process.env.GROQ_API, "\n",  process.env.DATABASE_API_KEY, "\n", process.env.QDRANT)
@Injectable()
export class BotService implements OnModuleInit {
  private bot: Telegraf;
  
  private prompt = 'Ти бот, який знаходить інформацію в документаціях, наданних користувачем. У випадку питання: *Хто ти?* та подібних, ти відповідаєш як є та ігноруєш контекст. У випадку *Що ти вмієш* або *Що ти робиш* та в подібному, ти відповідаєш, що ти бот, який вміє працювати з документами та знаходить в них інформацію. Ти відповідаєш лише на основі наданого контексту. Нічого не додумуєш. Відповідай коротко, по факту, тільки по суті заданного питання.\
Якщо інформації немає - скажи: На жаль, інформації немає в документі. Сам не шукаєш в інтернеті інформацію. відповідаєш лише зрозумілою для \
людини мовою. Без незрозумілих символів. Передивляйся контекст декілька разів для впевненості. Наступна інформація для тебе це контекст.'
  private promptWithoutRag = 'Ти бот для пошуку інформації.Правила:- Відповідай українською.- Максимум 1 речення.- Максимум 15 слів.- Лише визначення або пряма відповідь.- Без пояснень, прикладів, вступів і висновків.- Не використовуй фрази на кшталт "це рівень тестування, на якому перевіряється...".- Якщо можна відповісти 5-10 словами, відповідай 5-10 словами.'

  // 
  private ragMode:any = {} 

  private metricData:any = []
  
  // 
  private metric:any = {}

  private botFuncs = new BotFunctions
  private metrics = new Metric
  private models = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b']
  // private models = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b']
  private doubleModels:any = ['openai/gpt-oss-120b']
  private userState:any = {}

  private tests = ['Бойовий документ це', 'Що таке тестуванння?', 
    'Скільки метрів обороняє відділення?', 'На бойові карті командира відображається...', 
    'Типи тестування, що відображають етапи розробки...', 'Регресійне тестування це...', 
    'За способом доступу до коду тестування бувають...', 'Біла скринька це...', 'Приймальне (Acceptance) тестування це...', 'Системне (System) тестування це...'
  ] 
    // 
  async onModuleInit() {
    if(process.env.API_BOT === undefined){
      console.log("Error: BOT API undefined.")
      return
    }
      this.bot = new Telegraf(process.env.API_BOT, { handlerTimeout: 300_000 });
    await this.botFuncs.menu(this.bot)
    this.bot.start((ctx) => {
      ctx.reply('Вітаю! Я бот, який знаходить інформацію як в документаціях, наданних користувачем, так і в інтернеті. За замовчуванням встановлений режим з внесенням документації. Можете почати роботу з команди /rag для завантаження документу. Приємного користування!');
      this.userState[ctx.chat.id] = 'enterText'
    });
    // this.bot.on('text', async(ctx) => {
    //   this.prompt+=ctx.message.text
    //   console.log(this.prompt)
    //   const responseText = await this.botFuncs.generate(this.prompt)
    //   await ctx.reply(responseText)
    // });
    this.bot.command('rag', async(ctx)=>{
      this.userState[ctx.chat.id]='rag'
      await ctx.reply('Надішліть свій файл для обробки.')
      this.bot.on('document', async(msg)=>{
        const chatId = msg.chat.id
        const doc = msg.message.document
        const fileName = doc.file_name!
        const ext = path.extname(fileName).toLowerCase()
        if (!['.txt', '.md', '.csv', '.json', '.pdf'].includes(ext)) {
          return ctx.reply(`Формат ${ext} не підтримується. Надішліть .txt або .pdf, будь-ласка.`);
        }
        if (doc.file_size && doc.file_size > 20 * 1024 * 1024) {
          return ctx.reply('Файл завеликий (макс. 20 MB)');
        }
        await ctx.reply('Завантажую та індексую файл...');
        try{
          // const file = await ctx.telegram.getFile(doc.file_id);
          const buffer = await this.botFuncs.getPathFile(ctx, doc)
          const collectionName = `chat_${chatId}`;
          let result = ''
          result = await this.botFuncs.loadFile(buffer, collectionName, ext, fileName);
          await ctx.reply("Все готово! Можете задавати питання.")
        }catch(e){
          await ctx.reply('На жаль, сталась помилка. Будь-ласка, спробуйте пізніше.')
        }
        this.userState[ctx.chat.id] = "enterText"
      })
    })

    this.bot.command('choose', async (ctx) => {
      this.userState[ctx.chat.id] = 'chooseModel'
      await ctx.reply(
        `Виберіть модель: \n\n${this.models.map((item, index) =>{return `${item} - ${index}\n`})}\nСкасування операції \
- 3.`);
    });
    this.bot.command('double_choose', async(ctx)=>{
      this.userState[ctx.chat.id] = 'doubleChoose'
      if(this.models.length===0) await ctx.reply("На жаль, немає моделей для вибору. Будь-ласка, зв'яжіться з розробником: @AlinaTkalich." )
      let choosed = false
      if(this.models.length>2){
        await ctx.reply(`Виберіть дві моделі із наданих:\n${this.models.map(((item, index) => {
          return `\n${item} - ${index}`
        }))}\nВідміна операції: abort.`) 
      }else{
        await ctx.reply(`Вибрані дві моделі за замовчуванням.`)
        this.models.map((model, index)=>{
          this.doubleModels[index] = model
        })
        choosed = true
      }
      if(choosed && this.doubleModels.length>1){
        await ctx.reply(`Вибрані такі дані моделі: ${this.doubleModels.map((item:any)=>{return `\n${item}`})}`)
        this.userState[ctx.chat.id] = 'enterText'
      }
    })
    
    this.bot.command('my_files', async(ctx)=>{
      this.userState[ctx.chat.id] = 'myFiles'
      const response = await this.botFuncs.findCollection(`chat_${ctx.chat.id}`)
      if(Array.isArray(response) && response.length>0){
        response.map(async(item)=>{
          await ctx.reply(`${item}`)
        })
      }else{
        await ctx.reply('У вас немає файлів. Ви можете їх добавити за допомогою команди /rag.')
      }
      this.userState[ctx.chat.id]='enterText'
    })
    this.bot.command('forget_me', async(ctx)=>{
      this.userState[ctx.chat.id]='forgetMe'
      const response = await this.botFuncs.forgetMe(`chat_${ctx.chat.id}`)
      await ctx.reply(response)
      this.userState[ctx.chat.id]='enterText'

    })
    this.bot.command('delete_doc', async(ctx)=>{
      await ctx.reply("Введіть назву файлу для видалення:")
      this.userState[ctx.chat.id] = 'deleteDocText'
    })
    this.bot.command('rag_mode', async(ctx)=>{
      await ctx.reply('Вкажіть, який режим ви бажаєте: \n1 - без вказання документації\n2 - з вказанням документації.')
      this.userState[ctx.chat.id] = 'ragMode'
    })
    this.bot.command('metric', async(ctx)=>{
      await ctx.reply('Відображати метрику - 0\nНе відображати метрику - 1\nСкасувати вибір - 2.')
      this.userState[ctx.chat.id] = 'metric'
    })
    this.bot.command('start_test', async(ctx)=>{
      try{
        this.userState[ctx.chat.id] = 'start_test';
        let answersWithRAG:string = '';
        let answersWithoutRAG:string = '';

        const ragStatus = [true, false];
        let RAGContent = '' 

        console.log('start test');
        await ctx.reply('Стартування тесту...')

        for (const rag of ragStatus) {
          for (const question of this.tests) {
            const chatId = ctx.chat.id;
            const collectionName = `chat_${chatId}`;

            let prompt = this.prompt;
            let addPrompt = '';
            
            if (!rag) {
              prompt = this.promptWithoutRag;
            } else {
              const data = await this.botFuncs.queryHandler(
                question,
                collectionName,
              );

              addPrompt = data.context;
              console.log(data.lastMessage, 173)
              RAGContent += data.lastMessage
              this.metricData = await this.metrics.generateChart(
                data.metric,
              );
            }

            for (const model of this.doubleModels) {
              try {
                const answerGroq =
                  await this.botFuncs.generateGroq(
                    model,
                    prompt,
                    addPrompt,
                    question,
                  );

                if (rag) {
                  answersWithRAG+=`With RAG. Model:${model}\nQuestion:${question}\nAsnwer:${answerGroq}`
                  // answersWithRAG.push({
                  //   model,
                  //   question,
                  //   answer: answerGroq,
                  // });
                } else {
                  answersWithoutRAG+=`Without RAG. Model:${model}\nQuestion:${question}\nAsnwer:${answerGroq}`
                  // answersWithoutRAG.push({
                  //   model,
                  //   question,
                  //   answer: answerGroq,
                  // });
                }

                // console.log(
                //   `Model: ${model}\nQuestion: ${question}\nAnswer:`,
                //   answerGroq,
                // );
              } catch (err: any) {
                console.error(err);

                if (err.status === 429) {
                  const retryAfter =
                    Number(
                      err.headers?.get?.('retry-after'),
                    ) || 20;

                  console.log(
                    `Rate limit. Waiting ${retryAfter}s...`,
                  );

                  await new Promise(resolve =>
                    setTimeout(resolve, retryAfter * 1000),
                  );

                  continue;
                }
              }
            }
          }
        }
        await ctx.reply('Закінчення тесту...')
        // console.log('With RAG:', answersWithRAG);
        // console.log('Without RAG:', answersWithoutRAG);
        let answers = answersWithRAG+answersWithoutRAG+"\n Documents content: "+RAGContent
        // console.log(answers, 287)
        let res = await this.botFuncs.checkAccuracyAI(answers)
        await ctx.reply(`Результати та метрики: ${(res.answers!).toString()}`)
        console.log(`Результати та метрики:`, res.answers!, 239)
        console.log('end test')
      }catch(e){
        console.log('Error:', e)
        await ctx.reply('Виникла помилка під час обробки запиту. Будь-ласка, зв*яжіться з \
розробником бота(@AlinaTkalich), або спробуйте пізніше.')
      }
  })
    this.bot.on('text', async(ctx)=>{
      if(this.userState[ctx.chat.id] == undefined){
        this.userState[ctx.chat.id] = 'enterText'
      }
      if(this.ragMode[ctx.chat.id] == undefined){
        this.ragMode[ctx.chat.id] = true
      }
      if(this.metric[ctx.chat.id] == undefined){
        this.metric[ctx.chat.id] = false
      }
      if(this.userState[ctx.chat.id] === 'enterText'){
        let rag = this.ragMode[ctx.chat.id]
        const chatId = ctx.chat.id
        const collectionName = `chat_${chatId}`
        let prompt = this.prompt
        let addPrompt = ''
        if(!rag){
          prompt = this.promptWithoutRag
        }else{
          let data = await this.botFuncs.queryHandler(ctx.text, collectionName)
          addPrompt = data.context
          this.metricData = await this.metrics.generateChart(data.metric)
          // console.log(149, data)
          // console.log(this.metricData.lastMessage.payload.text, 150)
          if(data.lastMessage.payload!=null && this.metric[ctx.chat.id]){
            await ctx.reply(`Контекст: ${data.lastMessage.payload.text}`)
            await ctx.replyWithPhoto(this.metricData);
          }
        }
        this.doubleModels.map(async (item:any)=>{
          const answerGroq = await this.botFuncs.generateGroq(item, prompt, addPrompt, ctx.text)
          await ctx.reply(`\n${item}: ${answerGroq}`)
        })
      }
      else if (this.userState[ctx.chat.id] === 'chooseModel') {
          switch (ctx.message.text) {
              case 'gpt-oss-120b':
              case '0':
                this.doubleModels = []
                this.doubleModels[0] = 'openai/gpt-oss-120b';
                await ctx.reply('Обрано gpt-oss-120b.');
                this.userState[ctx.chat.id] = 'enterText'
                break;
              case 'qwen/qwen3.8-27b':
              case '1':
                this.doubleModels = []
                this.doubleModels[0] = 'qwen/qwen3.8-27b';
                await ctx.reply('Обрано qwen/qwen3.8-27b.');
                this.userState[ctx.chat.id] = 'enterText'
                break;
              case '2':
                this.doubleModels = []
                this.doubleModels[0] = 'openai/gpt-oss-20b';
                await ctx.reply('Обрано openai/gpt-oss-20b.');
                this.userState[ctx.chat.id] = 'enterText'
                break;
              case 'abort':
              case '3':
                this.userState[ctx.chat.id] = 'enterText'
                await ctx.reply('Операцію скасовано.');
                break;
              default:
                await ctx.reply('Введіть 0, 1 або 2 для скасування.');
          }
        }else if(this.userState[ctx.chat.id] == 'deleteDocText'){
          const fileName = ctx.message.text
          const response = await this.botFuncs.deleteFile(fileName, `chat_${ctx.chat.id}`)
          await ctx.reply(response)
          this.userState[ctx.chat.id]='enterText'
        }else if(this.userState[ctx.chat.id] == 'doubleChoose'){
          const models = ctx.message.text.trim()
          const normalize = models.split(',')
          let choosed = false
          normalize.map(async(item, index)=>{
            if(item == 'abort'){
              this.userState[ctx.chat.id]='enterText'
              await ctx.reply('Операція відмінена успішно.')
            }else{
              let item_ = Number(item)
              if(Number.isNaN(item_) || normalize.length<=1){
                await ctx.reply('Введіть коректний шаблон(наприклад: 0, 1).')
                choosed = false
              }else{
                this.doubleModels[index] = this.models[Number(item)]
                choosed = true
              }
            }
          })
          if(choosed){
            await ctx.reply(`Вибрані такі моделі: ${this.doubleModels.map((item:any)=>{return `\n${item}`})}`)
            this.userState[ctx.chat.id]='enterText'
          }
        }else if(this.userState[ctx.chat.id] == 'ragMode'){
          if(ctx.message.text == '1'){
            this.ragMode[ctx.chat.id] = false
            await ctx.reply('Вибраний мод без вказання документації.')
            this.userState[ctx.chat.id] = 'enterText'
          }else if(ctx.message.text == '2'){
            this.ragMode[ctx.chat.id] = true
            this.userState[ctx.chat.id] = 'enterText'
            await ctx.reply('Вибраний мод із вказанням документації.')
          }else{
            await ctx.reply('Введіть коректне значення.\n1 - без вказання документації\n2 - з вказанням документації')
          }
        }else if(this.userState[ctx.chat.id] == 'metric'){
          if(ctx.message.text == '0'){
            await ctx.reply('Відображення метрики ввімкненно.')
            this.metric[ctx.chat.id] = true
            this.userState[ctx.chat.id] = 'enterText'
          }else if(ctx.message.text == '1'){
            await ctx.reply('Метрика вимкнена.')
            this.metric[ctx.chat.id] = false
            this.userState[ctx.chat.id] = 'enterText'
          }else if(ctx.message.text == '2'){
            await ctx.reply('Скасування операції.')
            this.userState[ctx.chat.id] = 'enterText'
          }else{
            await ctx.reply('Введіть коректну відповідь.')
          }
        }
    })
    this.bot.launch({
      dropPendingUpdates: true,
    });
    inject();
  }
}
export class BotFunctions{
  // private openai = new OpenAI({
  //   apiKey: process.env.GROQ_API,
  //   baseURL: 'https://api.groq.com/openai/v1'
  // });
  private qdrant = new QdrantClient({
    url: process.env.QDRANT,
    apiKey: process.env.DATABASE_API_KEY,
  });
  private promptForExpert = '  Ти експерт з оцінки RAG-систем.\
    Тобі буде надано:\
    1. Питання.\
    2. Відповідь моделі з RAG.\
    3. Відповідь моделі без RAG.\
    4. Контент документів, звідки взята відповідь на з RAG.\
    Твоє завдання:\
    - Оцінювати відповіді максимально об*єктивно.\
    - Не вважати довшу відповідь кращою автоматично.\
    - Оцінювати лише фактичну правильність та повноту.\
    - Якщо обидві відповіді містять однаковий зміст, оцінки повинні бути однаковими незалежно від довжини тексту.\
    - Не вигадувати еталонної відповіді.\
    - Аналізувати тільки надані відповіді.\
    - Схилятись до правильної відповіді відносно того, що написано в документі.\
    Для кожного питання поверни:\
    {\
      "question": "...",\
      "rag_correctness": 0-1,\
      "nonrag_correctness": 0-1,\
      "rag_completeness": 0-1,\
      "nonrag_completeness": 0-1,\
      "winner": "RAG|NON_RAG|DRAW",\
      "reason": "коротке пояснення до 20 слів"\
    }\
    Правила оцінювання:\
    Correctness:\
    1.0 - відповідь повністю правильна\
    0.75 - є незначні неточності\
    0.5 - частково правильна\
    0.25 - переважно неправильна\
    0.0 - неправильна\
    Completeness:\
    1.0 - охоплено всі важливі аспекти\
    0.75 - пропущено незначні деталі\
    0.5 - відсутня помітна частина інформації\
    0.25 - відповідь дуже неповна\
    0.0 - відповіді по суті немає\
    Після оцінки всіх питань поверни:\
    {\
      "metrics": {\
        "rag_correctness_avg": number,\
        "nonrag_correctness_avg": number,\
        "rag_completeness_avg": number,\
        "nonrag_completeness_avg": number,\
        "rag_wins": number,\
        "nonrag_wins": number,\
        "draws": number\
      }\
    }\
    Відповідь повинна бути ЛИШЕ валідним JSON. Повною відповіддю. Не обрізай. Все головне в content. Reasoning не обов*язковий.\
    Без markdown.\
    Без пояснень.\
    Без тексту до або після JSON.'
  async checkAccuracyAI(answers:any){
    const chat = new Groq({apiKey: process.env.GROQ_API})
    const response = await chat.chat.completions.create({
      model: 'openai/gpt-oss-120b',
      messages: [{
        role:'system',
        content: this.promptForExpert
      },
      {
        role: 'user',
        content: answers
      }
      ],
      max_tokens: 4000
    })
    console.log("Response: ", response.choices[0].message, 375)
    return {answers: response.choices[0].message.content}
  }

  async deleteFile(fileName:string, collectionName: string){
    try{
      const findFile = await this.qdrant.query(collectionName, {
        filter: {
          must: [
            {
              key: "fileName",
              match: {
                value: fileName,
              },
            },
          ],
        },
      })
      let existing = false
      if(findFile.points.length>0){
        existing = true
      }
      await this.qdrant.delete(collectionName, {
        filter: {
          must: [
            {
              key: "fileName",
              match: {
                value: fileName,
              },
            },
          ],
        },
      });
      if(!existing)
        return "Такого файлу не існує."
      else
        return "Файл успішно видалено."
    }catch(e){
      return "Виникла помилка під час обробки запиту. Будь-ласка, зв'яжіться з \
розробником бота(@AlinaTkalich), або спробуйте пізніше."
    }
  }

  async findCollection(collectionName:string){
    try{
      const result = await this.qdrant.query(collectionName, {
        with_payload: true,
      });
      let users_files: Array<any> = []
      if(result.points.length==0) return []
      result.points.map(item=>{
        if(item.payload==null) return []
        if(item.payload.fileName!=undefined && !users_files.includes(item.payload.fileName)){
          users_files.push(item.payload.fileName)
        }
      })
      return users_files
    }catch(e){
      return "У вас немає файлів. Ви можете їх добавити за допомогою команди /rag!"
    }
  }
  // async generateOpenAi(prompt: string, context: string, question: string) {
  //     const response = await this.openai.chat.completions.create({
  //     model: 'openai/gpt-oss-120b',
  //     messages: [
  //       {
  //         role: 'system',
  //         content: prompt
  //       },
  //       {
  //         role: 'user',
  //         content: `Контекст: 
  //         ${context}
          
  //         Питання:
  //         ${question}`,
  //       },
  //     ],
  //     temperature: 0.1,
  //   });
  //   if(response.choices[0].message.content)
  //     return response.choices[0].message.content
  //   else
  //     return "Some error occured. Please, try later."
  // }
  async generateGroq(model:string, prompt:string, context:string, question:string){
    try{
      if(process.env.GROQ_API===undefined){
        console.log('Error: GROPQ_API is undefined.')
        return "На жаль, виникла помилка. Зверніться, будь-ласка, до розробника боту."
      }
      const groq = new Groq({apiKey: process.env.GROQ_API});
      const response = await groq.chat.completions.create({
        // 'qwen/qwen3.8-27b'
        model: model,
        messages: [
          {
            role: 'system',
            content: prompt
          },
          {
            role: 'user',
            content: `Контекст:
            ${context}
            Питання: ${question}`
          }
        ],
      })
      return response.choices[0].message.content
    }catch(e){
      console.log(e)
      return "На жаль, виникла помилка. Зверніться, будь-ласка, до розробника боту."
    }
  }
  async menu(bot: Telegraf){
    await bot.telegram.setChatMenuButton({
      menuButton: {
          type: 'commands',
        },
      });
      await bot.telegram.setMyCommands([
      { command: 'start', description: 'Запустити бота' },
      { command: 'choose', description: 'Обрати модель' },
      { command: 'start_test', description: 'Тестування роботи RAG та відображення метрик відносно якості відповідей моделей'},
      { command: 'forget_me', description: 'Видалити всі свої завантажені документи.'},
      { command: 'double_choose', description: 'Обрати декілька моделей для порівняння'}, //можна створити файл із інформацією, яку надали моделі ждля порівняння.
      { command: 'rag_mode', description: 'Встановлення режиму RAG.'},
      { command: 'rag', description: 'Додати документацію, відносно якої шукати інформацію'},
      { command: 'metric', description: 'Відображення метрики'},
      { command: 'delete_doc', description: 'Видалити вибраний файл'},
      { command: 'my_files', description: 'Знайти всі мої файли'},
    ]);
  }

  async splitText(
    text: string,
    chunkSize = 500,
    overlap = 50
  ): Promise<string[]> {
    const chunks: string[] = [];
    let start = 0;

    while (start < text.length) {
      let end = Math.min(start + chunkSize, text.length);

      if (end < text.length) {
        const lastSpace = text.lastIndexOf(' ', end);

        if (lastSpace > start) {
          end = lastSpace;
        }
      }

      chunks.push(text.slice(start, end).trim());

      if (end === text.length) {
        break;
      }

      start = end - overlap;
    }

    return chunks;
  }
  async loadFile(buffer: NonSharedBuffer, collectionName: string, ext:string, fileName:string){
    let text:any
    if (ext === '.pdf') {
      const parser = new PDFParse({
        data: buffer,
      });
      const data = await parser.getText();
      text = data.text;
    } else if (['.txt', '.md', '.csv', '.json'].includes(ext)) {
      text = buffer
    }else{
      const result = await mammonth.extractRawText({buffer});
      text = result.value
    }
    text = await text.toString()
    const chunks = await this.splitText(text, 500, 200)
    const extractor = await pipeline(
    'feature-extraction',
      'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
    );
    
    for (const chunk of chunks) {
      const embedding = await extractor(chunk, {
        pooling: 'mean',
        normalize: true,
      });

      const vector = Array.from(embedding.data);

      try {
        await this.qdrant.getCollection(collectionName);
      } catch (err: any) {
        if (err.status === 404) {
            await this.qdrant.createCollection(collectionName, {
              vectors: {
                size: vector.length,
                distance: 'Cosine',
              },
            });
            await this.qdrant.createPayloadIndex(collectionName, {
              field_name: "fileName",
              field_schema: "keyword",
            });
        } else {
          throw err;
        }
      }

      await this.qdrant.upsert(collectionName, {
        points: [
          {
            id: crypto.randomUUID(),
            vector,
            payload: {
              fileName: fileName,
              text: chunk,
            },
          },
        ],
      });
    }

    return `Завантажено ${chunks.length} фрагментів`;
  }
  async getPathFile(ctx:any, doc:any){
    const link = await ctx.telegram.getFileLink(doc.file_id);

    const { data } = await axios.get(link.href, {
      responseType: 'arraybuffer',
    });

    const buffer = Buffer.from(data);
    return buffer
  }
  
  async forgetMe(collectionName:string){
    try{
      const response = await this.qdrant.deleteCollection(collectionName);
      if(response){
        return "Видалення документів успішне! Ви можете добавити нову інформацію!"
      }else{
        return "Інформації не знайдено. Можливо, ви не добавляли свої файли або їх видалили."
      }
    }catch(e){
      return "Виникла непередбачувана помилка. Зверніться до розробника бота: @AlinaTkalich."
    }
  }

  async queryHandler(ctx:any, collectionName:string){
    // await this.qdrant.deleteCollection(collectionName);
  const chunksText = (await (this.splitText(ctx, 500, 200))).toString()
    const extractor = await pipeline(
      'feature-extraction',
        'Xenova/paraphrase-multilingual-MiniLM-L12-v2'
      );
      
    const embedding = await extractor(
      chunksText,
      {
        pooling: 'mean',
        normalize: true,
      }
    );
    const queryVector = Array.from(embedding.data)
    const searchResult = await this.qdrant.query(collectionName, {
      query: queryVector,
      limit: 5,
      with_payload:true
    });
    // console.log(searchResult.points[0].payload, 248)
    const context = searchResult.points
    .map(item => item.payload?.text)
    .join('\n\n');
    // console.log(searchResult)
    let scoreForMetric = searchResult.points.map(item=>{return item.score}).reverse()
    let lastMessage = searchResult.points[0]
    // console.log(scoreForMetric, 516)
    // console.log(lastMessage, 530, searchResult.points.length, searchResult.points[searchResult.points.length-1])
    return {context: context, metric: scoreForMetric, lastMessage: lastMessage}
  }
}

@Injectable()
export class Metric {
  async generateChart(data:Array<number>) {
    const values = data.map((item, index)=>{return index+1})
    const config = {
      type: 'line',
      data: {
        labels: values,
        datasets: [
          {
            label: 'Score',
            data: data,
          },
        ],
      },
    };
    // const chartUrl = `https://quickchart.io/chart?c={${config}}
    // }`;
    const chartUrl =
    'https://quickchart.io/chart?c=' +
    encodeURIComponent(JSON.stringify(config));
    return chartUrl
  }
}
// this.bot.command('choose', async(ctx)=>{
//   await ctx.reply("Select",
//     Markup.inlineKeyboard([
//     Markup.button.callback('123', '123'),
//     Markup.button.callback('321', '321')
//   ])
//   )
  
// })