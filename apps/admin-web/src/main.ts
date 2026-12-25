import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import 'element-plus/dist/index.css';
import App from './App.vue';
import AttachmentPreviewDialog from './components/attachment-preview/AttachmentPreviewDialog.vue';
import { router } from './router';
import './styles/index.css';

declare module 'vue' {
  interface GlobalComponents {
    AttachmentPreviewDialog: typeof AttachmentPreviewDialog;
  }
}

createApp(App)
  .use(createPinia())
  .use(router)
  .use(ElementPlus, { locale: zhCn })
  .component('AttachmentPreviewDialog', AttachmentPreviewDialog)
  .mount('#app');
