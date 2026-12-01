import { ElMessageBox, type ElMessageBoxOptions } from 'element-plus';
import { h, nextTick } from 'vue';

type ConfirmOptions = Pick<ElMessageBoxOptions, 'type' | 'confirmButtonText' | 'cancelButtonText'>;

let cancelConfirmation: (() => void) | undefined;

function close(): void {
  const cancel = cancelConfirmation;
  cancelConfirmation = undefined;
  cancel?.();
}

export const RouteMessageBox = {
  confirm(
    message: string,
    title: string,
    options: ConfirmOptions = {},
  ): ReturnType<typeof ElMessageBox.confirm> {
    close();

    let cancelBox: (() => void) | undefined;
    const confirmation = ElMessageBox.confirm(
      ({ cancel }) => {
        cancelBox = cancel;
        return h('p', message);
      },
      title,
      {
        ...options,
        appendTo: document.getElementById('admin-content') ?? undefined,
        closeOnClickModal: false,
        closeOnHashChange: false,
        lockScroll: false,
      },
    );

    const cancel = (): void => {
      if (cancelBox) {
        cancelBox();
      } else {
        void nextTick(() => cancelBox?.());
      }
    };
    cancelConfirmation = cancel;

    return confirmation.finally(() => {
      if (cancelConfirmation === cancel) cancelConfirmation = undefined;
    });
  },
  close,
};
