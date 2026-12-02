import { ElMessage } from 'element-plus';
import { ref } from 'vue';
import { checkLabelPrinter, printBarcodeLabels } from '../../../devices/label-printer';
import { useLabelPrinter } from '../../../devices/label-printer/use-label-printer';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { trackingBarcodeLabels, trackingPrintFailure } from './tracking-label-printing';
import { useTrackingErrorNotice, useTrackingSubmission } from './use-tracking-submission';

interface LabelCard {
  id: string;
  cardNo: string;
}

export function useCreateTrackingCards<T>(
  scope: WorkOrderPageScope,
  resultCards: (result: T) => readonly LabelCard[],
  errorPresentation?: 'global',
) {
  const mutation = useTrackingSubmission<T>(
    scope,
    (result) => {
      const cards = resultCards(result);
      return cards.length > 0 && cards.every((card) => Boolean(card.id && card.cardNo));
    },
    errorPresentation,
  );
  const printer = useLabelPrinter();
  const precheckNotice = useTrackingErrorNotice<string>(scope, (message) =>
    ElMessage.error({ message, grouping: true }),
  );
  const printing = ref(false);
  const printNotice = ref('');
  const printUnknown = ref(false);
  const printFailed = ref(false);
  let printOnSuccess = true;

  function reset(): void {
    precheckNotice.clear();
    mutation.reset();
  }

  async function perform(
    send: Parameters<typeof mutation.submit>[0],
    print: boolean,
  ): Promise<T | undefined> {
    if (printing.value || mutation.submitting.value || !scope.isActive() || !scope.isCurrent())
      return;
    precheckNotice.clear();
    printNotice.value = '';
    printUnknown.value = false;
    printFailed.value = false;
    printOnSuccess = print;
    if (!print) return mutation.submit(send);

    printing.value = true;
    let precheckPassed = false;
    let result: T | undefined;
    try {
      await printer.runOperation(async (settings) => {
        await checkLabelPrinter(settings);
        precheckPassed = true;
        if (!scope.isActive() || !scope.isCurrent()) return;
        result = await mutation.submit(send);
        if (result && scope.isCurrent()) {
          await printBarcodeLabels(trackingBarcodeLabels(resultCards(result)), settings);
          printNotice.value = '标签已提交打印服务，请核对实际出纸。';
        }
      });
    } catch (cause) {
      if (precheckPassed && !result) throw cause;
      if (result) {
        if (scope.isCurrent()) showPrintFailure(cause);
      } else {
        const reason = cause instanceof Error ? cause.message : '打印机未就绪';
        precheckNotice.show(`${reason}。本次建卡未提交，请到顶部“打印设置”检查后重试。`);
      }
    } finally {
      printing.value = false;
    }
    return result;
  }

  async function retryCreate(): Promise<T | undefined> {
    const result = await mutation.retry();
    if (!result || !printOnSuccess || !scope.isCurrent()) return result;
    printing.value = true;
    try {
      await printer.runOperation((settings) =>
        printBarcodeLabels(trackingBarcodeLabels(resultCards(result)), settings),
      );
      printNotice.value = '标签已提交打印服务，请核对实际出纸。';
    } catch (cause) {
      if (scope.isCurrent()) showPrintFailure(cause);
    } finally {
      printing.value = false;
    }
    return result;
  }

  function showPrintFailure(cause: unknown): void {
    const failure = trackingPrintFailure(cause);
    printFailed.value = true;
    printUnknown.value = failure.unknown;
    printNotice.value = failure.message;
  }

  return {
    ...mutation,
    printing,
    printNotice,
    printFailed,
    printUnknown,
    perform,
    retryCreate,
    reset,
  };
}
