use std::ptr;
use std::slice;

fn key(value: f64, desc: bool) -> u64 {
    let encoded = if value.is_nan() {
        u64::MAX
    } else {
        let bits = if value == 0.0 { 0 } else { value.to_bits() };
        if bits >> 63 == 1 {
            !bits
        } else {
            bits ^ (1 << 63)
        }
    };
    if desc { !encoded } else { encoded }
}

fn try_counting_order(values: &[f64], indices: &mut [u32], desc: bool) -> bool {
    let mut min = i32::MAX;
    let mut max = i32::MIN;
    for &index in indices.iter() {
        let value = values[index as usize];
        let integer = value as i32;
        if f64::from(integer) != value {
            return false;
        }
        min = min.min(integer);
        max = max.max(integer);
        // Bound the histogram by the requested row count, including for filtered views.
        if (i64::from(max) - i64::from(min)) as usize >= indices.len() {
            return false;
        }
    }
    if min == max {
        return true;
    }

    let mut counts = vec![0u32; (i64::from(max) - i64::from(min) + 1) as usize];
    let bucket = |index: u32| (values[index as usize] as i64 - i64::from(min)) as usize;
    for &index in indices.iter() {
        counts[bucket(index)] += 1;
    }
    let mut position = 0;
    let mut offsets = counts.iter_mut();
    while let Some(count) = if desc {
        offsets.next_back()
    } else {
        offsets.next()
    } {
        let size = *count;
        *count = position;
        position += size;
    }
    let mut output = vec![0; indices.len()];
    for &index in indices.iter() {
        let offset = &mut counts[bucket(index)];
        output[*offset as usize] = index;
        *offset += 1;
    }
    indices.copy_from_slice(&output);
    true
}

fn radix_order(values: &[f64], indices: &mut [u32], desc: bool) {
    if indices.len() < 2 {
        return;
    }
    let first = key(values[indices[0] as usize], desc);
    let mut varying = 0;
    let keys: Vec<_> = values
        .iter()
        .map(|&number| {
            let encoded = key(number, desc);
            varying |= encoded ^ first;
            encoded
        })
        .collect();
    if varying == 0 {
        return;
    }
    let key_for = |index: u32| keys[index as usize];
    let mut spare = vec![0; indices.len()];
    let mut in_spare = false;
    // A byte shared by every key cannot change the stable order.
    for shift in (0..64).step_by(8) {
        if (varying >> shift) & 255 == 0 {
            continue;
        }
        let (input, output) = if in_spare {
            (&spare[..], &mut *indices)
        } else {
            (&*indices, &mut spare[..])
        };
        let mut counts = [0; 256];
        let byte = |index| ((key_for(index) >> shift) & 255) as usize;
        for &index in input.iter() {
            counts[byte(index)] += 1;
        }
        let mut position = 0;
        for count in &mut counts {
            let amount = *count;
            *count = position;
            position += amount;
        }
        for &index in input.iter() {
            let bucket = byte(index);
            output[counts[bucket]] = index;
            counts[bucket] += 1;
        }
        in_spare = !in_spare;
    }
    if in_spare {
        indices.copy_from_slice(&spare);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn og_allocate(words: usize) -> *mut u64 {
    Box::into_raw(vec![0u64; words].into_boxed_slice()).cast()
}

/// # Safety
/// The pointer and word count describe a live allocation from og_allocate.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn og_release(buffer: *mut u64, words: usize) {
    unsafe { drop(Box::from_raw(ptr::slice_from_raw_parts_mut(buffer, words))) };
}

/// # Safety
/// Pointers describe disjoint allocations sized for their lengths.
/// Each index is less than length.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn og_sort_numeric(
    values: *const f64,
    length: usize,
    indices: *mut u32,
    count: usize,
    descending: u32,
) {
    let values = unsafe { slice::from_raw_parts(values, length) };
    let indices = unsafe { slice::from_raw_parts_mut(indices, count) };
    let desc = descending != 0;
    if indices.len() >= 2 && !try_counting_order(values, indices, desc) {
        radix_order(values, indices, desc);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_dense_signed_integers_and_keeps_ties_in_input_order() {
        let values = [f64::NAN, -2.0, 0.0, -0.0, -1.0, 1.0, -2.0, 0.5];
        let source = [6, 3, 5, 1, 4, 2];
        let mut asc = source;
        assert!(try_counting_order(&values, &mut asc, false));
        assert_eq!(asc, [6, 1, 4, 3, 2, 5]);
        let mut desc = source;
        assert!(try_counting_order(&values, &mut desc, true));
        assert_eq!(desc, [5, 3, 2, 4, 6, 1]);

        let boundary = [f64::from(i32::MIN), f64::from(i32::MIN + 1)];
        let mut rows = [0, 1];
        assert!(try_counting_order(&boundary, &mut rows, true));
        assert_eq!(rows, [1, 0]);
    }

    #[test]
    fn leaves_non_integer_and_wide_range_inputs_for_radix_order() {
        for cells in [
            [0.0, 0.5],
            [0.0, f64::NAN],
            [f64::from(i32::MIN), f64::from(i32::MAX)],
        ] {
            let mut rows = [1, 0];
            assert!(!try_counting_order(&cells, &mut rows, false));
            assert_eq!(rows, [1, 0]);
            radix_order(&cells, &mut rows, false);
            assert_eq!(rows, [0, 1]);
        }
    }

    #[test]
    fn preserves_ties_for_filtered_indices_and_orders_non_finite_values() {
        let cells = [
            f64::NAN,
            -3.0,
            -0.0,
            100.0,
            0.0,
            f64::INFINITY,
            f64::NEG_INFINITY,
            7.0,
        ];
        let mut rows = [0, 6, 4, 2, 3, 1, 5];
        radix_order(&cells, &mut rows, false);
        assert_eq!(rows, [6, 1, 4, 2, 3, 5, 0]);
        radix_order(&cells, &mut rows, true);
        assert_eq!(rows, [0, 5, 3, 4, 2, 1, 6]);
        radix_order(&cells, &mut [], true);
    }

    #[test]
    fn copies_the_result_of_one_varying_byte_and_preserves_ties() {
        let values = [3, 1, 3, 2].map(|bits| f64::from_bits(1.0f64.to_bits() | bits));
        let mut rows = [2, 0, 1, 3];
        radix_order(&values, &mut rows, false);
        assert_eq!(rows, [1, 3, 2, 0]);
        radix_order(&values, &mut rows, true);
        assert_eq!(rows, [2, 0, 3, 1]);
        radix_order(&[1.0; 4], &mut rows, false);
        assert_eq!(rows, [2, 0, 3, 1]);
    }

    #[test]
    fn aggregate_extrema_match_javascript_for_both_zero_orders() {
        let values = [0.0, -0.0, -0.0, 0.0, f64::INFINITY, f64::NAN, 7.0, -3.0];
        let keys = [0, 0, 1, 1, 0, 1, 2, 2];
        let mut output = [0.0f64; 16];
        unsafe {
            og_aggregate_numeric(
                values.as_ptr(),
                keys.as_ptr(),
                values.len(),
                output.as_mut_ptr(),
                4,
            );
        }
        for group in output[..8].chunks_exact(4) {
            assert_eq!(group[0], 2.0);
            assert!(group[2].is_sign_negative());
            assert!(group[3].is_sign_positive());
        }
        assert_eq!(&output[8..12], &[2.0, 4.0, -3.0, 7.0]);
        assert_eq!(&output[12..], &[0.0, 0.0, f64::INFINITY, f64::NEG_INFINITY]);
    }
}

/// # Safety
/// Pointers describe disjoint allocations with the stated lengths.
/// Indices address cells within the values allocation.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn og_filter_numeric(
    values: *const f64,
    length: usize,
    indices: *mut u32,
    count: usize,
    accepted: *const f64,
    accepted_count: usize,
) -> usize {
    let values = unsafe { slice::from_raw_parts(values, length) };
    let indices = unsafe { slice::from_raw_parts_mut(indices, count) };
    let accepted = unsafe { slice::from_raw_parts(accepted, accepted_count) };
    let mut keys: Vec<_> = accepted.iter().map(|&value| key(value, false)).collect();
    keys.sort_unstable();
    let mut found = 0;
    for offset in 0..indices.len() {
        let index = indices[offset];
        if keys
            .binary_search(&key(values[index as usize], false))
            .is_ok()
        {
            indices[found] = index;
            found += 1;
        }
    }
    found
}

/// # Safety
/// Pointers describe disjoint allocations. Output has groups times four f64 cells.
/// Every key addresses a group within the output allocation.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn og_aggregate_numeric(
    values: *const f64,
    keys: *const u32,
    length: usize,
    output: *mut f64,
    groups: usize,
) {
    let values = unsafe { slice::from_raw_parts(values, length) };
    let keys = unsafe { slice::from_raw_parts(keys, length) };
    let output = unsafe { slice::from_raw_parts_mut(output, groups * 4) };
    for cell in output.chunks_exact_mut(4) {
        cell.copy_from_slice(&[0.0, 0.0, f64::INFINITY, f64::NEG_INFINITY]);
    }
    for (&value, &bucket) in values.iter().zip(keys) {
        if !value.is_finite() {
            continue;
        }
        let start = bucket as usize * 4;
        let cell = &mut output[start..start + 4];
        cell[0] += 1.0;
        cell[1] += value;
        cell[2] = if cell[2] == 0.0 && value == 0.0 {
            f64::from_bits(cell[2].to_bits() | value.to_bits())
        } else {
            cell[2].min(value)
        };
        cell[3] = if cell[3] == 0.0 && value == 0.0 {
            f64::from_bits(cell[3].to_bits() & value.to_bits())
        } else {
            cell[3].max(value)
        };
    }
}
