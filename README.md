# Асистент з внутрішньої документації
## Що за бот?
Telegram-бот на NestJS для пошуку інформації у ваших документах
(Retrieval-Augmented Generation) з можливістю порівняння якості
відповідей LLM з RAG та без нього.
  
**Передумови: Node.js 18+, акаунт Groq API, Qdrant, Telegram Bot Token (@BotFather).**  

**Крок 1. Клонування та залежності:**  
`- bash`  
`- git clone <repo-url> && cd rag-telegram-bot`  
`- npm install`  

**Крок 2. Файл .env:**  
`- API_BOT=your_telegram_bot_token`  
`- GROQ_API=your_groq_api_key`  
`- QDRANT=https://your-qdrant-instance`  
`- DATABASE_API_KEY=your_qdrant_api_key`  

**Крок 3. Локальний Qdrant (за потреби):**  
`- bash`  
`- docker run -p 6333:6333 -p 6334:6334`  
`- -v $(pwd)/qdrant_storage:/qdrant/storage qdrant/qdrant`    

**Крок 4. Запуск:**  
`- bash`  
`- npm run start:dev                     # розробка`  
`- npm run build && npm run start:prod   # продакшн`  

## Можливості бота
### Робота з документами(RAG)

- /rag - завантаження файлу: .txt, .md, .csv, .json, .pdf (до 20 MB):
  -	Файл нарізається на чанки (500 символів, overlap 200), кодується в ембединги, зберігається в    Qdrant-колекції chat_<chatId>;
  -	/my_files - список завантажених файлів;
  -	/delete_doc - видалення конкретного файлу;
  -	/forget_me - повне очищення колекції користувача.
- Режими роботи:
  -	/rag_mode - перемикання:
    -	1 - без документації (модель відповідає сама);
    -	2 - з документацією (RAG);
  -	/metric - показ знайденого контексту + графік score-ів з Qdrant (0 - увімкнути, 1 - вимкнути, 2 - скасувати).
- Вибір моделей:
  -	/choose - вибір однієї моделі;
  -	/double_choose - вибір 2+ моделей для порівняльного тестування (наприклад 0, 1).

### Тестування та метрики

  -	/start_test - автоматичний бенчмарк:
    -	Проходить 10 тестових питань (this.tests);
    -	Для кожного - 2 прогони: With RAG і Without RAG;
    -	Для кожної обраної моделі генерує відповідь;
    -	Відповіді + контент документів передаються експертній LLM (gpt-oss-120b);
    -	Експерт повертає валідний JSON з метриками:
      -	rag_correctness, nonrag_correctness;
      -	rag_completeness, nonrag_completeness;
      -	winner (RAG / NON_RAG / DRAW);
      -	reason;
      -	підсумкові середні значення + кількість перемог.
      -	Обробка rate-limit (429) з retry-after.  

### Інтерфейс
  -	Кастомне меню команд через setMyCommands;
  -	Машина станів на userState[chatId] (enterText, rag, chooseModel, doubleChoose, ragMode, metric, deleteDocText, start_test, ...);
  -	Обробка помилок та повідомлення користувачу.