-- 任务报告目标结构。用于新库设计验证，现有服务的迁移和接口接入另行更新。
PRAGMA foreign_keys = ON;

CREATE TABLE test_tasks (
    id INTEGER PRIMARY KEY,
    model_code TEXT NOT NULL CHECK (length(trim(model_code)) > 0),
    task_name TEXT NOT NULL CHECK (length(trim(task_name)) > 0),
    started_at TEXT NOT NULL,
    finished_at TEXT
) STRICT;
CREATE INDEX ix_test_tasks_model_started ON test_tasks(model_code, started_at DESC, id DESC);

CREATE TABLE task_devices (
    id INTEGER PRIMARY KEY,
    task_id INTEGER NOT NULL REFERENCES test_tasks(id),
    serial TEXT NOT NULL,
    environment TEXT CHECK (json_valid(environment) AND json_type(environment) = 'object'),
    status TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT,
    UNIQUE (task_id, serial)
) STRICT;

CREATE TABLE case_results (
    id INTEGER PRIMARY KEY,
    task_device_id INTEGER NOT NULL REFERENCES task_devices(id),
    round INTEGER NOT NULL CHECK (round >= 1),
    case_name TEXT NOT NULL,
    execution TEXT CHECK (json_valid(execution) AND json_type(execution) = 'object'),
    action_stats TEXT CHECK (json_valid(action_stats) AND json_type(action_stats) = 'object'),
    UNIQUE (task_device_id, round, case_name)
) STRICT;

CREATE TABLE operation_timing (
    id INTEGER PRIMARY KEY,
    case_result_id INTEGER NOT NULL REFERENCES case_results(id),
    trace_name TEXT NOT NULL,
    scene TEXT,
    operation_type TEXT NOT NULL CHECK (operation_type IN ('startup', 'click')),
    op_start_ns INTEGER,
    package_name TEXT,
    process_name TEXT,
    activity TEXT,
    startup_type TEXT,
    response_ms REAL,
    duration_ms REAL,
    running_ns INTEGER,
    runnable_ns INTEGER,
    uninterruptible_sleep_ns INTEGER,
    interruptible_sleep_ns INTEGER,
    uninterruptible_io_sleep_ns INTEGER,
    uninterruptible_non_io_sleep_ns INTEGER
) STRICT;
CREATE INDEX ix_operation_timing_case ON operation_timing(case_result_id);

CREATE TABLE operation_animation (
    id INTEGER PRIMARY KEY,
    case_result_id INTEGER NOT NULL REFERENCES case_results(id),
    trace_name TEXT NOT NULL,
    scene TEXT,
    animation_type TEXT NOT NULL,
    op_start_ns INTEGER,
    package_name TEXT,
    activity TEXT,
    duration_ms REAL,
    animator_fps REAL,
    animation_frames_ms TEXT CHECK (json_valid(animation_frames_ms) AND json_type(animation_frames_ms) = 'array'),
    transaction_frames_ms TEXT CHECK (json_valid(transaction_frames_ms) AND json_type(transaction_frames_ms) = 'array')
) STRICT;
CREATE INDEX ix_operation_animation_case ON operation_animation(case_result_id);

CREATE TABLE radar_metrics (
    id INTEGER PRIMARY KEY,
    case_result_id INTEGER NOT NULL REFERENCES case_results(id),
    log_name TEXT NOT NULL,
    metric_type TEXT NOT NULL,
    raw_name TEXT,
    activity TEXT,
    animation_type TEXT,
    marks TEXT NOT NULL CHECK (json_valid(marks) AND json_type(marks) = 'array'),
    counts TEXT NOT NULL CHECK (json_valid(counts) AND json_type(counts) = 'array'),
    details TEXT CHECK (json_valid(details) AND json_type(details) = 'object')
) STRICT;
CREATE INDEX ix_radar_metrics_case ON radar_metrics(case_result_id);

CREATE TABLE io_stat (
    id INTEGER PRIMARY KEY,
    case_result_id INTEGER NOT NULL REFERENCES case_results(id),
    stage TEXT NOT NULL CHECK (stage IN ('start', 'end')),
    log_name TEXT NOT NULL,
    observed_at TEXT,
    block_device TEXT NOT NULL,
    read_count INTEGER,
    read_merge_count INTEGER,
    read_sectors INTEGER,
    read_ms INTEGER,
    write_count INTEGER,
    write_merge_count INTEGER,
    write_sectors INTEGER,
    write_ms INTEGER,
    inflight_io INTEGER,
    io_time_ms INTEGER,
    weighted_io_ms INTEGER,
    discard_count INTEGER,
    discard_merge_count INTEGER,
    discard_sectors INTEGER,
    discard_ms INTEGER,
    flush_count INTEGER,
    flush_ms INTEGER,
    UNIQUE (case_result_id, block_device, stage)
) STRICT;

CREATE TABLE io_measure (
    id INTEGER PRIMARY KEY,
    case_result_id INTEGER NOT NULL REFERENCES case_results(id),
    log_name TEXT NOT NULL,
    layer TEXT NOT NULL CHECK (layer IN ('fs', 'blk', 'scsi')),
    read_count INTEGER,
    write_count INTEGER,
    other_count INTEGER,
    all_count INTEGER,
    read_4_8ms_count INTEGER,
    read_8_16ms_count INTEGER,
    read_gt16ms_count INTEGER,
    write_4_8ms_count INTEGER,
    write_8_16ms_count INTEGER,
    write_gt16ms_count INTEGER,
    UNIQUE (case_result_id, layer)
) STRICT;

CREATE TABLE proc_memory (
    id INTEGER PRIMARY KEY,
    case_result_id INTEGER NOT NULL REFERENCES case_results(id),
    stage TEXT NOT NULL CHECK (stage IN ('start', 'end')),
    log_name TEXT NOT NULL,
    observed_at TEXT,
    mem_total INTEGER,
    mem_free INTEGER,
    mem_available INTEGER,
    active_anon INTEGER,
    inactive_anon INTEGER,
    active_file INTEGER,
    inactive_file INTEGER,
    unevictable INTEGER,
    mlocked INTEGER,
    swap_total INTEGER,
    swap_free INTEGER,
    slab INTEGER,
    sunreclaim INTEGER,
    dma_buf_used INTEGER,
    dma_buf_cache INTEGER,
    direct_reclaim INTEGER,
    compact_stall INTEGER,
    compact_success INTEGER,
    workingset_refault_anon INTEGER,
    workingset_refault_file INTEGER,
    pgpgin INTEGER,
    pgpgout INTEGER,
    pswpin INTEGER,
    pswpout INTEGER,
    kswapd_high_wmark_hit_quickly INTEGER,
    kswapd_low_wmark_hit_quickly INTEGER,
    some_avg10 REAL,
    some_avg60 REAL,
    some_avg300 REAL,
    full_avg10 REAL,
    full_avg60 REAL,
    full_avg300 REAL,
    protect_lru INTEGER,
    hyperhold_out_times INTEGER,
    hyperhold_out_comp_size INTEGER,
    hyperhold_out_ori_size INTEGER,
    hyperhold_in_times INTEGER,
    hyperhold_in_comp_size INTEGER,
    hyperhold_in_ori_size INTEGER,
    zswapd_wake_up INTEGER,
    zswapd_empty_round INTEGER,
    zswapd_swapout INTEGER,
    UNIQUE (case_result_id, stage)
) STRICT;

CREATE TABLE dumpsys_meminfo (
    id INTEGER PRIMARY KEY,
    task_device_id INTEGER NOT NULL REFERENCES task_devices(id),
    round INTEGER NOT NULL CHECK (round >= 1),
    log_name TEXT NOT NULL,
    observed_at TEXT,
    free_ram INTEGER,
    dma_buf_mapped INTEGER,
    dma_buf_unmapped INTEGER,
    gpu_dmabuf INTEGER,
    gpu_private INTEGER,
    used_ram_pss INTEGER,
    used_ram_kernel INTEGER,
    zram_physical_used INTEGER,
    zram_swap INTEGER,
    zram_total_swap INTEGER,
    UNIQUE (task_device_id, round)
) STRICT;

CREATE TABLE jank_log (
    id INTEGER PRIMARY KEY,
    task_device_id INTEGER NOT NULL REFERENCES task_devices(id),
    round INTEGER NOT NULL CHECK (round >= 1),
    log_name TEXT NOT NULL,
    metric_type TEXT NOT NULL,
    value REAL NOT NULL
) STRICT;
CREATE INDEX ix_jank_log_device_round ON jank_log(task_device_id, round);

CREATE TABLE system_events (
    id INTEGER PRIMARY KEY,
    task_device_id INTEGER NOT NULL REFERENCES task_devices(id),
    round INTEGER NOT NULL CHECK (round >= 1),
    log_name TEXT NOT NULL,
    event_type TEXT NOT NULL,
    event_time TEXT,
    value REAL,
    details TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(details) AND json_type(details) = 'object')
) STRICT;
CREATE INDEX ix_system_events_device_round ON system_events(task_device_id, round);
