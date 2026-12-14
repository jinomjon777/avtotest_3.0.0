// Premium sahifasidagi foydalanuvchi sharhlari. Faqat HAQIQIY sharhlar (rozilik bilan) qo'shing —
// to'qima sharh foydalanuvchini aldaydi va ishonchni yo'qotadi. Ro'yxat bo'sh bo'lsa bo'lim ko'rinmaydi.
//
// Namuna:
//   { name: "Dilshod R.", city: "Toshkent", text: "2 haftada tayyorlanib, imtihondan birinchi urinishda o'tdim.", rating: 5 },
export interface Review {
  name: string;
  city?: string;
  text: string;
  /** 1–5 */
  rating: number;
}

export const REVIEWS: Review[] = [];