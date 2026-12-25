import { textLength } from '@mes/contracts/text';
import { ElMessage } from 'element-plus';

export function textLimit(maxlength: number) {
  function checkInsertion(event: Event, inserted: string) {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    const next = field.value.slice(0, start) + inserted + field.value.slice(end);
    if (next.length <= maxlength * 2 && textLength(next) <= maxlength) return;
    event.preventDefault();
    ElMessage.warning({
      message: `最多填写 ${maxlength} 个字符，请缩短后再输入。`,
      grouping: true,
    });
  }

  return {
    maxlength,
    countGraphemes: textLength,
    onBeforeinput(event: InputEvent) {
      if (event.isComposing || !event.cancelable) return;
      if (event.inputType === 'insertLineBreak') checkInsertion(event, '\n');
      if (event.inputType === 'insertText' && event.data) checkInsertion(event, event.data);
    },
    onPaste(event: ClipboardEvent) {
      const pasted = event.clipboardData?.getData('text/plain');
      if (!pasted) return;
      const lineBreak = event.target instanceof HTMLTextAreaElement ? '\n' : '';
      checkInsertion(event, pasted.replace(/\r\n?|\n/g, lineBreak));
    },
  };
}
