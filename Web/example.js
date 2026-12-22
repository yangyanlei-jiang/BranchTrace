// A small, local example. The same analyzers that read real repositories build
// the graph. Keep one contiguous edit per file and derive both views from it.
globalThis.exampleSnapshot = function exampleSnapshot() {
  function file(path, source) {
    const rows = source.split('\n');
    const additions = rows.filter(row => row.startsWith('+')).length;
    const deletions = rows.filter(row => row.startsWith('-')).length;
    const changed = additions + deletions > 0;
    const content = rows.filter(row => !row.startsWith('-'))
      .map(row => row.replace(/^\+/, '')).join('\n') + '\n';
    let patch = '';
    if (changed) {
      const marked = rows.map(row => /^[+-]/.test(row));
      const start = Math.max(0, marked.indexOf(true) - 3);
      const end = marked.lastIndexOf(true) + 4;
      const body = rows.slice(start, end).map(row => /^[+-]/.test(row) ? row : ' ' + row);
      const before = (start + 1) + ',' + (body.length - additions);
      const after = (start + 1) + ',' + (body.length - deletions);
      patch = [
        'diff --git a/' + path + ' b/' + path,
        '--- a/' + path,
        '+++ b/' + path,
        '@@ -' + before + ' +' + after + ' @@',
        ...body, ''
      ].join('\n');
    }
    return { path, status: changed ? 'M' : ' ', scopes: changed ? ['committed'] : [], changed, additions, deletions, patch, content };
  }

  return {
    root: '/example/store-api',
    name: 'store-api',
    branch: 'feat/order-discount',
    head: '82ae639c',
    base: 'main',
    refs: ['HEAD', 'HEAD~1', 'feat/order-discount', 'main'],
    mergeBase: '94e73ac2',
    includeWorking: false,
    warnings: [],
    files: [
      file('routes/api.php', String.raw`<?php

use App\Http\Controllers\OrderController;
use Illuminate\Support\Facades\Route;

Route::post('/api/orders', [OrderController::class, 'store']);
Route::get('/api/orders/{order}', [OrderController::class, 'show']);`),

      file('app/Http/Controllers/OrderController.php', String.raw`<?php

namespace App\Http\Controllers;

use App\Models\Order;
use App\Services\OrderService;
use Illuminate\Support\Facades\DB;

class OrderController extends Controller
{
    public function store()
    {
        $cart = auth()->user()->cart;
        $cart->applyCode(request('coupon'));
        return DB::transaction(fn () =>
            OrderService::create($cart)
        );
    }

    public function show(Order $order)
    {
        $this->authorize('view', $order);
-        return $order;
+        return $order->load([
+            'items',
+            'coupon',
+        ]);
    }
}`),

      file('app/Services/OrderService.php', String.raw`<?php

namespace App\Services;

use App\Models\Cart;

class OrderService
{
    public static function create(
        Cart $cart
    ) {
        $sum = $cart->subtotal();
-        return $cart->checkout($sum);
+        $off = CouponService::discount(
+            $cart->coupon, $sum
+        );
+
+        StockService::reserve($cart);
+        $net = $sum - $off;
+        return $cart->checkout($net);
    }
}`),

      file('app/Services/CouponService.php', String.raw`<?php

namespace App\Services;

use App\Models\Coupon;

class CouponService
{
    public static function discount(
        ?Coupon $coupon, int $sum
    ): int {
-        return $coupon?->value ?? 0;
+        if (!$coupon?->isValid()) {
+            return 0;
+        }
+
+        $value = $coupon->value;
+        return min($sum, $value);
    }
}`),

      file('app/Services/StockService.php', String.raw`<?php

namespace App\Services;

use App\Models\Cart;
use App\Models\Stock;

class StockService
{
    public static function reserve(
        Cart $cart
    ): void {
        foreach ($cart->items as $item) {
            $id = $item->stock_id;
-            $row = Stock::find($id);
+            $row = Stock::query()
+                ->lockForUpdate()
+                ->findOrFail($id);
            $row->reserve($item->qty);
        }
    }
}`),

      file('resources/js/Checkout.vue', `<script setup lang="ts">
import { ref } from 'vue'
import { createOrder } from './orders'

const coupon = ref('')

async function submitOrder() {
  await createOrder(coupon.value)
}
</script>

<template>
  <input v-model="coupon">
  <button @click="submitOrder">提交订单</button>
</template>`),

      file('resources/js/orders.ts', `import { postJSON } from './http'

export function createOrder(
  code: string
) {
-  return postJSON('/api/orders', {})
+  const coupon = code.trim() || null
+  return postJSON('/api/orders', {
+    coupon
+  })
}`),

      file('resources/js/http.js', `export async function postJSON(url, data) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
+      'Accept': 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(data)
  })
+  if (!response.ok) {
+    throw new Error('提交失败')
+  }
  return response.json()
}`),

      file('config/orders.php', `<?php

return [
-    'reservation_minutes' => 10,
+    'reservation_minutes' => 15,
];`)
    ]
  };
};
