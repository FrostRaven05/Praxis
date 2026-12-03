import { DatePicker } from "./DatePicker";
import { shiftCalendarDate as shiftDate } from "./calendar-controls";

const weekdays = ["一", "二", "三", "四", "五", "六", "日"];

export function DateStrip({
  date,
  today,
  onSelect,
  disabled = false,
}: {
  date: string;
  today: string;
  onSelect: (date: string) => void;
  disabled?: boolean;
}) {
  const value = new Date(date + "T12:00:00Z");
  const monday = shiftDate(date, -((value.getUTCDay() + 6) % 7));
  const label = `${value.getUTCMonth() + 1}月${value.getUTCDate()}日`;
  return (
    <div className="date-strip-row">
      <nav className="date-strip" aria-label="日期导航">
        <button
          type="button"
          className="date-strip-arrow"
          aria-label="上一周"
          disabled={disabled}
          onClick={() => onSelect(shiftDate(date, -7))}
        >
          <svg
            className="svg-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m14 6-6 6 6 6" />
          </svg>
        </button>
        <div className="date-strip-days">
          {Array.from({ length: 7 }, (_, index) => {
            const item = shiftDate(monday, index);
            const selected = item === date;
            const isToday = item === today;
            return (
              <button
                key={item}
                type="button"
                disabled={disabled}
                className={`date-strip-day day-pill${selected ? " is-selected active" : ""}${isToday ? " is-today" : ""}`}
                aria-label={`${item}${isToday ? " 今天" : ""}`}
                aria-pressed={selected}
                aria-current={isToday ? "date" : undefined}
                onClick={() => onSelect(item)}
              >
                <span className="date-strip-weekday wk" aria-hidden="true">
                  {weekdays[index]}
                </span>
                <span className="date-strip-number dt num">
                  {item.slice(-2)}
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="date-strip-arrow"
          aria-label="下一周"
          disabled={disabled}
          onClick={() => onSelect(shiftDate(date, 7))}
        >
          <svg
            className="svg-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m10 6 6 6-6 6" />
          </svg>
        </button>
        <DatePicker
          className="date-strip-label"
          label="查看日期"
          display={label}
          value={date}
          today={today}
          disabled={disabled}
          onChange={onSelect}
        />
      </nav>
      <button
        type="button"
        className="date-strip-today"
        title="回到今天"
        disabled={disabled || date === today}
        aria-label="回到今天"
        onClick={() => onSelect(today)}
      >
        今天
      </button>
    </div>
  );
}
