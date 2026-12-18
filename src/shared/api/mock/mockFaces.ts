// モックの表情の絵（色の違う丸の PNG）。本番の表情（表情シートから切り出した PNG）と同じく、アバターとして表示できる形にする。
import type { AgentExpressions, ExpressionSlot } from '@/shared/types/domain';

/** 生成した表情の代わり（32px の丸。思案は青・喜びは黄・集中は赤・困惑は灰・閃きは緑） */
export const MOCK_FACES: Readonly<Record<ExpressionSlot, string>> = {
  thinking:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAZ0lEQVR42u3XMQ7AIAwEQd7Nc/JJyk0dKYog2PiKK7ZEmo5z69dola0+YLJQAJttAQjqF4DglgAkNQUguU8Ah3oFcDgDHgCKMsAAAwzQAfgvkACUDxKJSSYxSiVmucRhInGaSRynqd3p+C3CS2lN+AAAAABJRU5ErkJggg==',
  joy: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAaElEQVR42u3XsQ3AIAxEUUZk4gzFAj91pCiCYOMrrvgl0us4t3H1VtnqAyYLBbDZFoCgfgEIbglAUlMAkvsEcKhXAIcz4AGgKAMMMMAAHYD/AglA+SCRmGQSo1RilkscJhKnmcRxmtoNXFjhs1zsdlkAAAAASUVORK5CYII=',
  focus:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAaElEQVR42u3XsQ3AIAxEUUZlhIzNFj91pCiCYOMrrvgl0us4t3H1VtnqAyYLBbDZFoCgfgEIbglAUlMAkvsEcKhXAIcz4AGgKAMMMMAAHYD/AglA+SCRmGQSo1RilkscJhKnmcRxmtoN3CzBpErzGKkAAAAASUVORK5CYII=',
  confused:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAaUlEQVR42u3XsQ3AIAxEUfYfgCEyBKv91JGiCIKNr7jil0iv49z6NVplqw+YLBTAZlsAgvoFILglAElNAUjuE8ChXgEczoAHgKIMMMAAA3QA/gskAOWDRGKSSYxSiVkucZhInGYSx2lqN6xc2bMFVTnsAAAAAElFTkSuQmCC',
  eureka:
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAZklEQVR42u3XMQ7AIAwEQf4v3pfvLDVSFEGw8RVXbIk0HefWn94q233AYqEADjsCENQvAMFtAUhqCUBynwAu9QrgcgZMAIoywAADDNAB+C+QAJQPEolJJjFKJWa5xGEicZpJHKepDQ4vmbOJNvH9AAAAAElFTkSuQmCC',
};

/** 生成の結果（5つのスロットすべて） */
export function mockGeneratedFaces(): AgentExpressions {
  return { ...MOCK_FACES };
}
