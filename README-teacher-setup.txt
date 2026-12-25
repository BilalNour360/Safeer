خطوات تفعيل صفحة المدرس (مرة واحدة)

1. ادخل console.firebase.google.com وأنشئ مشروعاً جديداً.
2. من Build ثم Authentication ثم Sign-in method، فعّل طريقتين:
   - Email/Password
   - Anonymous
3. من Build ثم Firestore Database، أنشئ قاعدة بيانات (Production mode).
4. من تبويب Rules في Firestore، امسح كل شيء والصق محتوى ملف firestore.rules، ثم Publish.
5. من Authentication ثم Users، اضغط Add user وأنشئ حسابك: إيميلك وباسورد قوي. انسخ الـ User UID.
6. من Firestore Data، أنشئ collection اسمه users، وفيه مستند رقمه (Document ID) هو الـ UID اللي نسخته، وبداخله حقل واحد:
   role  (نوعه string)  وقيمته  teacher
7. من Project settings ثم Your apps، أضف تطبيق ويب، وانسخ بيانات الإعداد والصقها في ملف firebase-config.js.
8. من Authentication ثم Settings ثم Authorized domains، أضف safeer0.vercel.app.
9. ارفع الملفات على Vercel.

بعدها: الطلاب يكتبوا أسماءهم ويدخلوا، وإنت تضغط "Teacher sign in" أسفل صفحة الدخول وتدخل بإيميلك.

--- الفصل المباشر (Live Classroom) ---
الملف classroom.js بيضيف زرار "الفصل المباشر" في الشريط العلوي:
- مكالمة صوت أو صوت وصورة بين المدرس والطالب.
- مشاركة نافذة واحدة أو الشاشة كلها (المتصفح بيسأل المستخدم يختار إيه).
- سبورة بيضاء + رسم فوق الشاشة المشتركة، والاتنين يرسموا في نفس اللحظة.
- مؤشر الطالب بيظهر على شاشة الطرف التاني.

قبل ما يشتغل لازم:
1. Firebase يكون متفعّل في firebase-config.js (وإلا المكالمات مش هتشتغل).
2. firestore.rules يتحدّث بالنسخة الجديدة اللي فيها safeer_calls.
3. الموقع يكون على https (Vercel بيعملها تلقائي).

ملاحظة: التحكم في ماوس جهاز المدرس نفسه (بره المتصفح) مش ممكن من الويب.
